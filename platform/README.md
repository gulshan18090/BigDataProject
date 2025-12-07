

# Industrial Data Platform (MVP)

This directory contains the infrastructure and code for the Open-Source Data Platform for Complex Industrial Data.

## Architecture

**Stack:** Data Atelier Frontend → Declarative Pipeline (JSON) → PySpark Jobs → Delta Lake (on MinIO/S3)

### Data Flow
```
CSV/Parquet Files → Data Atelier (Mapping + KG) → DeclarativePipelineSpec (JSON)
                                                        ↓
                                             SparkJobGenerator.compile()
                                                        ↓
                                              PySpark Code + Config
                                                        ↓
                                           Spark Submit → Spark Master
                                                        ↓
                                        Bronze → Silver → Gold Delta Tables
```

### Declarative Pipeline Architecture

The platform uses a **declarative, concept-aware pipeline specification** that separates:

1. **Pipeline Definition (JSON)**: What transformations to apply
2. **Code Generation (SparkJobGenerator)**: How to execute them on Spark
3. **Execution (Spark Cluster)**: Actually running the ETL

This allows:
- **Version control** of pipeline specs as JSON
- **Reproducibility** through deterministic code generation
- **Lineage tracking** built into every pipeline
- **Concept-aware mappings** using the Knowledge Graph

## Directory Structure

*   `docker-compose.yml`: Defines the local infrastructure (Kafka, Spark, MinIO, Prometheus, Grafana).
*   `spark/jobs/`: PySpark jobs (auto-generated from DeclarativePipelineSpec)
    - `ingest_job.py`: Generic Kafka → Delta ETL job
    - `unified_daily_production_job.py`: Example declarative pipeline job
*   `spark/configs/`: Configuration files
    - `mapping_config.json`: Legacy mapping config
    - `sample_declarative_pipeline.json`: Example DeclarativePipelineSpec
*   `kafka/schemas/`: Canonical Data Model (CDM) definitions (Avro schemas).
*   `ingestion/`: Python FastAPI service for file upload and Kafka publishing
*   `monitoring/`: Prometheus and Grafana configuration

## Getting Started

### 1. Start Infrastructure
Run the following command to start all services:
```bash
cd platform
docker-compose up -d
```

This starts:
- **Kafka + Zookeeper** (ports 9092, 29092)
- **Schema Registry** (port 8081)
- **Kafka UI** (port 8082)
- **Spark Master** (port 8083 for Web UI, 7077 for submit)
- **Spark Worker** (2 cores, 2GB memory)
- **MinIO** (port 9000 for S3, 9001 for console)
- **Prometheus** (port 9090)
- **Grafana** (port 3001)
- **Ingestion API** (port 8000)

### 2. Generate Pipeline from Data Atelier

1. Open **Data Atelier** frontend at `http://localhost:3000`
2. Upload source CSV files
3. Select target canonical schema
4. Review auto-generated mappings (powered by 4-layer enterprise mapper)
5. Click **Generate Pipeline** → **Spark Backend** tab
6. Configure output format (Delta Lake recommended), write mode, storage tier
7. Download:
   - `*_job.py` - The PySpark script
   - `*_config.json` - The declarative pipeline spec

### 3. Deploy to Spark

```bash
# Copy generated files to spark volumes
cp your_pipeline_job.py platform/spark/jobs/
cp your_pipeline_config.json platform/spark/configs/

# Submit the job
docker exec spark-master spark-submit \
  --master spark://spark-master:7077 \
  --packages io.delta:delta-core_2.12:2.4.0,org.apache.hadoop:hadoop-aws:3.3.4 \
  --conf "spark.sql.extensions=io.delta.sql.DeltaSparkSessionExtension" \
  --conf "spark.sql.catalog.spark_catalog=org.apache.spark.sql.delta.catalog.DeltaCatalog" \
  /opt/spark/work-dir/jobs/your_pipeline_job.py
```

### 4. Monitor Execution

- **Spark UI**: http://localhost:8083
- **MinIO Console**: http://localhost:9001 (minioadmin/minioadmin)
- **Grafana**: http://localhost:3001 (admin/admin)

## Declarative Pipeline Spec Structure

```json
{
  "id": "pipeline_unified_production_v1",
  "name": "Unified Daily Production",
  "targetTable": "unified_daily_production",
  "tableOntology": "ProductionLevel",
  "grain": "Daily",
  
  "sourceTables": [
    { "name": "daily_production", "format": "delta", "tableOntology": "ProductionLevel" },
    { "name": "well_info", "format": "delta", "tableOntology": "Dimension" }
  ],
  
  "joins": [
    {
      "leftTable": "daily_production",
      "rightTable": "well_info",
      "joinType": "left",
      "on": [{ "leftColumn": "well_name", "rightColumn": "well_name", "conceptId": "concept:well_identifier" }],
      "confidence": 0.95
    }
  ],
  
  "transformations": [
    {
      "targetColumn": "actual_oil_rate_m3",
      "sourceColumn": "oil_rate_m3d",
      "conceptId": "concept:actual_oil_rate",
      "logic": "coalesce",
      "defaultValue": 0.0
    }
  ],
  
  "validations": [
    { "column": "well_name", "rule": "mustBeNonNull", "severity": "error" },
    { "column": "actual_oil_rate_m3", "rule": "mustBeNonNegative", "severity": "warning" }
  ],
  
  "qualityRules": {
    "deduplicateBy": ["well_name", "date_stamp"],
    "filterCondition": "actual_oil_rate_m3 IS NOT NULL"
  },
  
  "executionHints": {
    "partitionBy": ["platform_name", "date_stamp"],
    "broadcastTables": ["well_info"]
  }
}
```

## Delta Lake Layout (MinIO)

*   `s3a://datalake/bronze/`: Raw ingested data (minimal transformations)
*   `s3a://datalake/silver/`: Cleaned, concept-mapped, validated data
*   `s3a://datalake/gold/`: Aggregated metrics, BI-ready tables

## Concept-Aware Features

The platform integrates with Data Atelier's Knowledge Graph for:

### 1. Concept Matching
Columns are linked to domain concepts (e.g., `oil_rate_m3d` → `concept:actual_oil_rate`)

### 2. Table Ontology
Tables are classified by their semantic level:
- `ProductionLevel`: Daily/monthly production records
- `AllocationLevel`: Allocation factors
- `TestLevel`: Well tests
- `PTALevel`: Pressure transient analysis
- `EventLevel`: Operational events
- `ReservoirPropertyLevel`: Formation properties
- `Dimension`: Master data (wells, platforms)

### 3. Grain Alignment
Automatic aggregation when joining tables of different grains (e.g., Daily → Monthly)

### 4. Unit Conversions
Built-in oil & gas unit conversions:
- Volume: m³ ↔ stb, sm³ ↔ mscf
- Pressure: bar ↔ psi, kPa → psi
- Temperature: °C ↔ °F
- Length: m ↔ ft

## Development

### Adding New Spark Jobs

1. Generate from Data Atelier (recommended)
2. Or create manually following the pattern in `unified_daily_production_job.py`

### Customizing UDFs

Add custom PySpark UDFs in `spark/jobs/` and register them in your job:
```python
from pyspark.sql.types import DoubleType

def custom_conversion(value):
    # Your logic here
    return float(value) * 1.5

spark.udf.register("custom_conversion", custom_conversion, DoubleType())
```

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `MINIO_ENDPOINT` | `http://minio:9000` | S3-compatible storage endpoint |
| `MINIO_ACCESS_KEY` | `minioadmin` | S3 access key |
| `MINIO_SECRET_KEY` | `minioadmin` | S3 secret key |
| `DATALAKE_BASE` | `s3a://datalake` | Base path for Delta tables |
| `PIPELINE_CONFIG` | `/opt/spark/work-dir/configs/...` | Path to pipeline config JSON |
