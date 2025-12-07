"""
Complete Spark ETL Pipeline for Bronze → Silver → Gold layers.
Reads from Kafka, applies transformations, writes to Delta Lake.
Production-ready with proper error handling and schema management.
"""
from pyspark.sql import SparkSession
from pyspark.sql.functions import *
from pyspark.sql.types import *
from delta import DeltaTable
import json
import os

# === CONFIGURATION ===
KAFKA_SERVERS = os.environ.get('KAFKA_SERVERS', 'kafka:9092')
MINIO_ENDPOINT = os.environ.get('MINIO_ENDPOINT', 'http://minio:9000')
MINIO_ACCESS_KEY = os.environ.get('MINIO_ACCESS_KEY', 'minioadmin')
MINIO_SECRET_KEY = os.environ.get('MINIO_SECRET_KEY', 'minioadmin')
CHECKPOINT_BASE = 's3a://datalake/checkpoints'
DATALAKE_BASE = 's3a://datalake'
CONFIG_PATH = os.environ.get('MAPPING_CONFIG', '/opt/spark/work-dir/configs/mapping_config.json')

def load_mapping_config():
    """Load mapping configuration from file."""
    try:
        with open(CONFIG_PATH, 'r') as f:
            return json.load(f)
    except Exception as e:
        print(f"Warning: Could not load mapping config: {e}")
        return {"sources": []}

# === UNIT CONVERSION UDFs ===
def psi_to_bar(psi):
    if psi is None:
        return None
    return float(psi) * 0.0689476

def fahrenheit_to_celsius(f):
    if f is None:
        return None
    return (float(f) - 32) * 5/9

# === CREATE SPARK SESSION ===
def create_spark_session():
    return SparkSession.builder \
        .appName("IndustrialDataPlatform-ETL") \
        .config("spark.jars.packages", 
                "io.delta:delta-core_2.12:2.4.0,"
                "org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.0,"
                "org.apache.hadoop:hadoop-aws:3.3.4") \
        .config("spark.sql.extensions", "io.delta.sql.DeltaSparkSessionExtension") \
        .config("spark.sql.catalog.spark_catalog", "org.apache.spark.sql.delta.catalog.DeltaCatalog") \
        .config("spark.hadoop.fs.s3a.endpoint", MINIO_ENDPOINT) \
        .config("spark.hadoop.fs.s3a.access.key", MINIO_ACCESS_KEY) \
        .config("spark.hadoop.fs.s3a.secret.key", MINIO_SECRET_KEY) \
        .config("spark.hadoop.fs.s3a.path.style.access", "true") \
        .config("spark.hadoop.fs.s3a.impl", "org.apache.hadoop.fs.s3a.S3AFileSystem") \
        .getOrCreate()

spark = create_spark_session()
spark.sparkContext.setLogLevel("WARN")

# Register UDFs
spark.udf.register("psi_to_bar", psi_to_bar, DoubleType())
spark.udf.register("f_to_c", fahrenheit_to_celsius, DoubleType())

# Load config
config = load_mapping_config()

# === BRONZE LAYER: Kafka → Raw Delta ===
print("=" * 60)
print("Starting Bronze Layer - Kafka to Delta")
print("=" * 60)

kafka_options = {
    "kafka.bootstrap.servers": KAFKA_SERVERS,
    "subscribePattern": "raw\\..*",
    "startingOffsets": "earliest",
    "failOnDataLoss": "false"
}

raw_stream = spark.readStream \
    .format("kafka") \
    .options(**kafka_options) \
    .load()

bronze_df = raw_stream.select(
    col("key").cast("string").alias("message_key"),
    col("value").cast("string").alias("raw_value"),
    col("topic"),
    col("partition"),
    col("offset"),
    col("timestamp").alias("kafka_timestamp"),
    current_timestamp().alias("processing_time"),
    to_date(col("timestamp")).alias("ingest_date")
)

bronze_query = bronze_df.writeStream \
    .format("delta") \
    .outputMode("append") \
    .option("checkpointLocation", f"{CHECKPOINT_BASE}/bronze/raw_events") \
    .partitionBy("ingest_date", "topic") \
    .start(f"{DATALAKE_BASE}/bronze/raw_events")

# === SILVER & GOLD LAYER: Process in batches ===
def process_batch(df, epoch_id):
    """Process each micro-batch: apply mappings, validate, write Silver & Gold."""
    if df.count() == 0:
        return
    
    print(f"Processing batch {epoch_id} with {df.count()} records")
    
    # Parse JSON from raw_value
    parsed_df = df.withColumn("parsed", from_json(col("raw_value"), 
        StructType([
            StructField("entity_id", StringType(), True),
            StructField("measurement_id", StringType(), True),
            StructField("timestamp_utc", StringType(), True),
            # Removed domain-specific pressure columns for neutrality
            StructField("temperature_c", DoubleType(), True),
            StructField("temperature_f", DoubleType(), True),
            StructField("flow_rate_m3_h", DoubleType(), True),
            StructField("source_system", StringType(), True),
            StructField("asset_id", StringType(), True),
            StructField("latitude", DoubleType(), True),
            StructField("longitude", DoubleType(), True),
            StructField("speed_kmh", DoubleType(), True),
            StructField("entity_id", StringType(), True),
            StructField("entity_type", StringType(), True),
            StructField("event_type", StringType(), True),
            StructField("event_timestamp_utc", StringType(), True),
            StructField("payload", StringType(), True),
        ])
    ))
    
    # --- SILVER: Measurements ---
    measurements_df = parsed_df.filter(col("topic").contains("measurements"))
    if measurements_df.count() > 0:
        silver_measurements = measurements_df.select(
            coalesce(col("parsed.measurement_id"), 
                     concat(col("parsed.entity_id"), lit("_"), col("kafka_timestamp"))).alias("measurement_id"),
            col("parsed.entity_id"),
            to_timestamp(col("parsed.timestamp_utc")).alias("timestamp_utc"),
            # Pressure normalization removed
            coalesce(col("parsed.temperature_c"), (col("parsed.temperature_f") - 32) * 5/9).alias("temperature_c"),
            col("parsed.flow_rate_m3_h"),
            coalesce(col("parsed.source_system"), lit("unknown")).alias("source_system"),
            current_timestamp().alias("_processed_at"),
            to_date(col("parsed.timestamp_utc")).alias("event_date")
        ).filter(col("entity_id").isNotNull())

        silver_measurements.write.format("delta").mode("append").option("mergeSchema", "true") \
            .save(f"{DATALAKE_BASE}/silver/measurements")
        print(f"  Silver: wrote {silver_measurements.count()} measurements")    # --- SILVER: GPS Positions ---
    gps_df = parsed_df.filter(col("topic").contains("gps_positions"))
    if gps_df.count() > 0:
        silver_gps = gps_df.select(
            concat(col("parsed.asset_id"), lit("_"), col("kafka_timestamp")).alias("position_id"),
            col("parsed.asset_id"),
            to_timestamp(col("parsed.timestamp_utc")).alias("timestamp_utc"),
            col("parsed.latitude"),
            col("parsed.longitude"),
            col("parsed.speed_kmh"),
            coalesce(col("parsed.source_system"), lit("unknown")).alias("source_system"),
            current_timestamp().alias("_processed_at"),
            to_date(col("parsed.timestamp_utc")).alias("event_date")
        ).filter(
            (col("asset_id").isNotNull()) &
            (col("latitude").between(-90, 90)) &
            (col("longitude").between(-180, 180))
        )
        
        silver_gps.write.format("delta").mode("append").option("mergeSchema", "true") \
            .save(f"{DATALAKE_BASE}/silver/gps_positions")
        print(f"  Silver: wrote {silver_gps.count()} GPS positions")
    
    # --- SILVER: Operational Events ---
    events_df = parsed_df.filter(col("topic").contains("operational_events"))
    if events_df.count() > 0:
        silver_events = events_df.select(
            concat(col("parsed.entity_id"), lit("_"), col("kafka_timestamp")).alias("event_id"),
            col("parsed.entity_type"),
            col("parsed.entity_id"),
            col("parsed.event_type"),
            to_timestamp(col("parsed.event_timestamp_utc")).alias("event_timestamp_utc"),
            col("parsed.payload"),
            coalesce(col("parsed.source_system"), lit("unknown")).alias("source_system"),
            current_timestamp().alias("_processed_at"),
            to_date(col("parsed.event_timestamp_utc")).alias("event_date")
        ).filter(col("entity_id").isNotNull())
        
        silver_events.write.format("delta").mode("append").option("mergeSchema", "true") \
            .save(f"{DATALAKE_BASE}/silver/operational_events")
        print(f"  Silver: wrote {silver_events.count()} operational events")
    
    # --- GOLD LAYER: Aggregations ---
    try:
        # Daily Summary
        measurements_silver = spark.read.format("delta").load(f"{DATALAKE_BASE}/silver/measurements")
        gold_summary = measurements_silver.groupBy("entity_id", "event_date").agg(
            count("*").alias("measurement_count"),
            # Pressure aggregates removed
            avg("temperature_c").alias("avg_temperature_c"),
            sum("flow_rate_m3_h").alias("total_flow_m3")
        ).withColumn("_computed_at", current_timestamp())
        
        gold_summary.write.format("delta").mode("overwrite").option("mergeSchema", "true") \
            .save(f"{DATALAKE_BASE}/gold/well_measurements_daily")
        print("  Gold: well_measurements_daily updated")
    except Exception as e:
        print(f"  Gold well aggregation skipped: {e}")
    
    try:
        # Fleet Metrics
        gps_silver = spark.read.format("delta").load(f"{DATALAKE_BASE}/silver/gps_positions")
        gold_fleet = gps_silver.groupBy("asset_id", "event_date").agg(
            count("*").alias("position_count"),
            avg("speed_kmh").alias("avg_speed_kmh"),
            max("speed_kmh").alias("max_speed_kmh")
        ).withColumn("_computed_at", current_timestamp())
        
        gold_fleet.write.format("delta").mode("overwrite").option("mergeSchema", "true") \
            .save(f"{DATALAKE_BASE}/gold/fleet_route_metrics")
        print("  Gold: fleet_route_metrics updated")
    except Exception as e:
        print(f"  Gold fleet aggregation skipped: {e}")

# Start Silver/Gold processing stream
silver_query = bronze_df.writeStream \
    .foreachBatch(process_batch) \
    .option("checkpointLocation", f"{CHECKPOINT_BASE}/silver") \
    .trigger(processingTime="30 seconds") \
    .start()

print("ETL Pipeline running. Press Ctrl+C to stop.")
spark.streams.awaitAnyTermination()
