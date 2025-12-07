"""
PySpark Pipeline: Unified Daily Production Pipeline
Target Table: unified_daily_production
Generated: 2024-12-04T10:00:00Z
Version: 1.0.0

This is an auto-generated Spark job from Data Atelier declarative pipeline.
Table Ontology: ProductionLevel
Grain: Daily

Source Tables:
  - daily_production (delta, ~500000 rows)
  - well_info (delta, ~1500 rows)
  - areal_allocation_factors (delta, ~50000 rows)

Lineage: daily_production.csv, well_info.csv, areal_allocation_factors.csv
"""

from pyspark.sql import SparkSession, DataFrame
from pyspark.sql.functions import (
    col, lit, when, coalesce, trim, lower, upper,
    to_date, to_timestamp, date_format,
    sum as spark_sum, avg as spark_avg, min as spark_min, max as spark_max,
    first, last, count, countDistinct,
    expr, broadcast, current_timestamp, monotonically_increasing_id
)
from pyspark.sql.types import (
    StructType, StructField, StringType, IntegerType, LongType,
    DoubleType, FloatType, BooleanType, DateType, TimestampType
)
from pyspark.sql.window import Window
from delta import DeltaTable
from delta.tables import *
import json
import os
import sys
from datetime import datetime
from typing import Dict, List, Optional

# =============================================================================
# CONFIGURATION
# =============================================================================

CONFIG_PATH = os.environ.get("PIPELINE_CONFIG", "/opt/spark/work-dir/configs/sample_declarative_pipeline.json")
MINIO_ENDPOINT = os.environ.get("MINIO_ENDPOINT", "http://minio:9000")
MINIO_ACCESS_KEY = os.environ.get("MINIO_ACCESS_KEY", "minioadmin")
MINIO_SECRET_KEY = os.environ.get("MINIO_SECRET_KEY", "minioadmin")
DATALAKE_BASE = os.environ.get("DATALAKE_BASE", "s3a://datalake")

def load_config() -> dict:
    """Load pipeline configuration from JSON file."""
    try:
        with open(CONFIG_PATH, "r") as f:
            return json.load(f)
    except Exception as e:
        print(f"Warning: Could not load config: {e}")
        return {}

# =============================================================================
# SPARK SESSION
# =============================================================================

def create_spark_session() -> SparkSession:
    """Create Spark session with Delta Lake and S3 support."""
    builder = SparkSession.builder \
        .appName("Unified Daily Production Pipeline") \
        .config("spark.jars.packages", 
                "io.delta:delta-core_2.12:2.4.0,"
                "org.apache.hadoop:hadoop-aws:3.3.4") \
        .config("spark.sql.extensions", "io.delta.sql.DeltaSparkSessionExtension") \
        .config("spark.sql.catalog.spark_catalog", "org.apache.spark.sql.delta.catalog.DeltaCatalog") \
        .config("spark.hadoop.fs.s3a.endpoint", MINIO_ENDPOINT) \
        .config("spark.hadoop.fs.s3a.access.key", MINIO_ACCESS_KEY) \
        .config("spark.hadoop.fs.s3a.secret.key", MINIO_SECRET_KEY) \
        .config("spark.hadoop.fs.s3a.path.style.access", "true") \
        .config("spark.hadoop.fs.s3a.impl", "org.apache.hadoop.fs.s3a.S3AFileSystem")

    return builder.getOrCreate()

# =============================================================================
# MAIN PIPELINE
# =============================================================================

def run_pipeline(spark: SparkSession, input_paths: Dict[str, str]) -> DataFrame:
    """
    Execute the Unified Daily Production Pipeline pipeline.
    
    Args:
        spark: SparkSession instance
        input_paths: Dict mapping source table names to file/table paths
    
    Returns:
        DataFrame: Transformed unified data
    """

    # -------------------------------------------------------------------------
    # STEP 1: Load Source Tables
    # -------------------------------------------------------------------------
    print(f"Loading source: daily_production")
    daily_production = spark.read.format("delta").load(
        input_paths.get("daily_production", f"{DATALAKE_BASE}/bronze/daily_production")
    )
    print(f"  Loaded {daily_production.count()} rows from daily_production")

    print(f"Loading source: well_info")
    well_info = spark.read.format("delta").load(
        input_paths.get("well_info", f"{DATALAKE_BASE}/bronze/well_info")
    )
    print(f"  Loaded {well_info.count()} rows from well_info")

    print(f"Loading source: areal_allocation_factors")
    areal_allocation_factors = spark.read.format("delta").load(
        input_paths.get("areal_allocation_factors", f"{DATALAKE_BASE}/bronze/areal_allocation_factors")
    )
    print(f"  Loaded {areal_allocation_factors.count()} rows from areal_allocation_factors")

    # -------------------------------------------------------------------------
    # STEP 2: Join Tables
    # -------------------------------------------------------------------------
    joined_df = daily_production

    # Join 1: daily_production LEFT JOIN well_info
    # Confidence: 95%
    # Reasoning: Both tables share well_identifier concept; high-confidence join
    joined_df = joined_df.join(
        broadcast(well_info),
        col("well_name") == well_info["well_name"],
        "left"
    )

    # Join 2: daily_production LEFT JOIN areal_allocation_factors
    # Confidence: 85%
    # Reasoning: Join on well + horizon for allocation factor lookup
    joined_df = joined_df.join(
        broadcast(areal_allocation_factors),
        (col("well_name") == areal_allocation_factors["well_name"]) & 
        (col("geological_horizon") == areal_allocation_factors["geological_horizon"]),
        "left"
    )

    # -------------------------------------------------------------------------
    # STEP 3: Column Transformations
    # -------------------------------------------------------------------------
    # Transform: well_name → well_name
    #   Concept: Well Identifier
    # Transform: date_d → date_stamp
    #   Concept: Date
    # Transform: platform_name → platform_name
    #   Concept: Platform Name
    # Transform: geological_horizon → geological_horizon
    #   Concept: Geological Horizon
    # Transform: oil_rate_m3d → actual_oil_rate_m3
    #   Concept: Actual Oil Rate
    #   Direct mapping with null handling
    # Transform: water_rate_m3d → actual_water_rate_m3
    #   Concept: Actual Water Rate
    # Transform: gas_rate_sm3d → actual_gas_rate_m3
    #   Concept: Actual Gas Rate
    # Transform: wct_pct → watercut_pct
    #   Concept: Water Cut
    #   Use provided WCT or calculate from rates
    # Transform: allocation_factor → allocation_factor
    #   Join to allocation table; default to 1.0 if no match
    # Transform: oil_rate_m3d → allocated_oil_m3
    #   Apply allocation factor to raw oil rate
    # Transform: well_type → well_type
    #   Concept: Well Type
    result = joined_df.select(
        trim(lower(col("well_name"))).alias("well_name"),
        to_date(col("date_d")).alias("date_stamp"),
        col("platform_name").alias("platform_name"),
        trim(lower(col("geological_horizon"))).alias("geological_horizon"),
        coalesce(col("oil_rate_m3d"), lit(0.0)).alias("actual_oil_rate_m3"),
        coalesce(col("water_rate_m3d"), lit(0.0)).alias("actual_water_rate_m3"),
        coalesce(col("gas_rate_sm3d"), lit(0.0)).alias("actual_gas_rate_m3"),
        expr("COALESCE(wct_pct, (water_rate_m3d / NULLIF(water_rate_m3d + oil_rate_m3d, 0)) * 100)").alias("watercut_pct"),
        coalesce(col("allocation_factor"), lit(1.0)).alias("allocation_factor"),
        expr("oil_rate_m3d * COALESCE(allocation_factor, 1.0)").alias("allocated_oil_m3"),
        trim(lower(col("well_type"))).alias("well_type")
    )

    # -------------------------------------------------------------------------
    # STEP 4: Data Quality Validations
    # -------------------------------------------------------------------------
    # Validation: well_name mustBeNonNull
    result = result.filter(col("well_name").isNotNull())
    # Validation: date_stamp mustBeNonNull
    result = result.filter(col("date_stamp").isNotNull())
    # Validation: actual_oil_rate_m3 mustBeNonNegative
    result = result.withColumn("_val_actual_oil_rate_m3",
        when(~(col("actual_oil_rate_m3") >= 0), lit("Oil rate should not be negative")).otherwise(lit(None))
    )
    # Validation: watercut_pct mustBeInRange
    result = result.withColumn("_val_watercut_pct",
        when(~((col("watercut_pct") >= 0) & (col("watercut_pct") <= 100)), lit("Water cut must be between 0 and 100%")).otherwise(lit(None))
    )
    # Validation: allocation_factor mustBeInRange
    result = result.withColumn("_val_allocation_factor",
        when(~((col("allocation_factor") >= 0) & (col("allocation_factor") <= 2)), lit("Allocation factor typically between 0 and 2")).otherwise(lit(None))
    )

    # -------------------------------------------------------------------------
    # STEP 5: Quality Rules (Dedup, Filter, Sort)
    # -------------------------------------------------------------------------
    # Deduplicate by: well_name, geological_horizon, date_stamp
    result = result.dropDuplicates([
        "well_name",
        "geological_horizon",
        "date_stamp"
    ])

    # Filter: actual_oil_rate_m3 IS NOT NULL OR actual_water_rate_m3 IS NOT NULL OR actual_gas_rate_m3 IS NOT NULL
    result = result.filter("actual_oil_rate_m3 IS NOT NULL OR actual_water_rate_m3 IS NOT NULL OR actual_gas_rate_m3 IS NOT NULL")

    # Sort by: well_name asc, date_stamp desc
    result = result.orderBy(col("well_name").asc(), col("date_stamp").desc())

    # -------------------------------------------------------------------------
    # STEP 6: Add Lineage Metadata
    # -------------------------------------------------------------------------
    result = result.withColumn("_pipeline_id", lit("pipeline_unified_daily_production_v1"))
    result = result.withColumn("_pipeline_version", lit("1.0.0"))
    result = result.withColumn("_processed_at", current_timestamp())

    return result

# =============================================================================
# WRITE OUTPUT
# =============================================================================

def write_output(df: DataFrame, output_path: str, options: dict) -> None:
    """Write the result DataFrame to storage."""
    write_mode = options.get("write_mode", "overwrite")
    partition_by = options.get("partition_by", [])

    if write_mode == "merge" and options.get("merge_keys"):
        # Delta Lake MERGE (upsert)
        merge_keys = options["merge_keys"]
        merge_condition = " AND ".join([f"target.{k} = source.{k}" for k in merge_keys])
        
        if DeltaTable.isDeltaTable(spark, output_path):
            delta_table = DeltaTable.forPath(spark, output_path)
            delta_table.alias("target").merge(
                df.alias("source"),
                merge_condition
            ).whenMatchedUpdateAll().whenNotMatchedInsertAll().execute()
        else:
            # First write - create table
            writer = df.write.format("delta").mode("overwrite")
            if partition_by:
                writer = writer.partitionBy(*partition_by)
            writer.save(output_path)
    else:
        writer = df.write.format("delta").mode(write_mode)
        if partition_by:
            writer = writer.partitionBy(*partition_by)
        writer.option("mergeSchema", "true").save(output_path)

# =============================================================================
# ENTRY POINT
# =============================================================================

if __name__ == "__main__":
    print("=" * 80)
    print("Starting Pipeline: Unified Daily Production Pipeline")
    print("=" * 80)

    # Load configuration
    config = load_config()

    # Create Spark session
    spark = create_spark_session()
    spark.sparkContext.setLogLevel("WARN")

    # Define input paths (override with config or environment)
    input_paths = {
        "daily_production": os.environ.get("INPUT_DAILY_PRODUCTION", f"{DATALAKE_BASE}/bronze/daily_production"),
        "well_info": os.environ.get("INPUT_WELL_INFO", f"{DATALAKE_BASE}/bronze/well_info"),
        "areal_allocation_factors": os.environ.get("INPUT_AREAL_ALLOCATION_FACTORS", f"{DATALAKE_BASE}/bronze/areal_allocation_factors"),
    }

    # Run pipeline
    result = run_pipeline(spark, input_paths)

    # Show sample
    print("\nSample output:")
    result.show(20, truncate=False)
    print(f"\nTotal rows: {result.count()}")

    # Write output to silver layer
    output_path = os.environ.get("OUTPUT_PATH", f"{DATALAKE_BASE}/silver/unified_daily_production")
    write_options = {
        "write_mode": "overwrite",
        "partition_by": ["platform_name", "date_stamp"],
    }
    write_output(result, output_path, write_options)

    print(f"\nPipeline complete. Output written to: {output_path}")
    print("=" * 80)

    spark.stop()
