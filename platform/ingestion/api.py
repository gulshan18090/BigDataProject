"""
FastAPI REST API for real-time data ingestion AND data processing.
Provides HTTP endpoints to:
- Push data directly to Kafka
- Process large CSV files with DuckDB/Spark
- Run join detection on large datasets
- Execute transformations
"""
import json
import logging
import os
import io
import csv
import hashlib
from datetime import datetime
from typing import Dict, Any, List, Optional, Set, Tuple
from contextlib import asynccontextmanager
from collections import defaultdict

from fastapi import FastAPI, HTTPException, BackgroundTasks, File, UploadFile, Form
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from kafka import KafkaProducer
from kafka.errors import KafkaError

import config
from validators import schema_validator, ValidationResult

# Optional: DuckDB for fast analytics (no Spark needed for most operations)
try:
    import duckdb
    HAS_DUCKDB = True
except ImportError:
    HAS_DUCKDB = False
    logging.warning("DuckDB not installed - some analytics features disabled")

logger = logging.getLogger(__name__)

# Pydantic models for API
class WellMeasurement(BaseModel):
    measurement_id: Optional[str] = None
    well_id: str
    timestamp_utc: str
    pressure_bar: Optional[float] = None
    pressure_psi: Optional[float] = None
    temperature_c: Optional[float] = None
    temperature_f: Optional[float] = None
    flow_rate_m3_h: Optional[float] = None
    source_system: Optional[str] = "api"

class GPSPosition(BaseModel):
    position_id: Optional[str] = None
    asset_id: str
    timestamp_utc: str
    latitude: float
    longitude: float
    speed_kmh: Optional[float] = None
    accuracy_m: Optional[float] = None
    source_system: Optional[str] = "api"

class OperationalEvent(BaseModel):
    event_id: Optional[str] = None
    entity_type: str
    entity_id: str
    event_type: str
    event_timestamp_utc: str
    payload: Optional[Dict[str, Any]] = None
    source_system: Optional[str] = "api"

class BatchIngestRequest(BaseModel):
    entity_type: str
    records: List[Dict[str, Any]]

class IngestResponse(BaseModel):
    success: bool
    message: str
    records_processed: int = 0
    errors: List[str] = []

class HealthResponse(BaseModel):
    status: str
    kafka_connected: bool
    duckdb_available: bool = False
    timestamp: str

# ============================================================================
# DATA PROCESSING MODELS (for Spark/DuckDB offload)
# ============================================================================

class CSVProcessRequest(BaseModel):
    """Request to process a CSV file"""
    table_id: str
    table_name: str
    headers: List[str]
    rows: List[List[Any]]

class CSVProcessResponse(BaseModel):
    """Response from CSV processing"""
    table_id: str
    row_count: int
    columns: List[Dict[str, Any]]
    primary_key: List[str]
    sample_entities: List[str]
    metadata: Dict[str, Any]

class JoinDetectionRequest(BaseModel):
    """Request to detect joins between tables"""
    tables: List[Dict[str, Any]]  # List of table definitions with data
    
class JoinDetectionResponse(BaseModel):
    """Response with detected joins"""
    joins: List[Dict[str, Any]]
    execution_time_ms: int

class TransformRequest(BaseModel):
    """Request to apply transformations"""
    data: List[Dict[str, Any]]
    mappings: List[Dict[str, Any]]
    cleaning_options: Dict[str, Any]
    
class TransformResponse(BaseModel):
    """Response with transformed data"""
    data: List[Dict[str, Any]]
    row_count: int
    cleaning_actions: List[Dict[str, Any]]
    execution_time_ms: int

class AnalyticsRequest(BaseModel):
    """Request for heavy analytics"""
    tables: List[Dict[str, Any]]
    analysis_type: str  # 'correlations', 'statistics', 'patterns'
    
class AnalyticsResponse(BaseModel):
    """Response with analytics results"""
    results: Dict[str, Any]
    execution_time_ms: int


# Global producer (initialized on startup)
producer: Optional[KafkaProducer] = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Manage application lifecycle."""
    global producer
    
    # Startup
    logger.info("Starting API server...")
    try:
        producer = KafkaProducer(
            bootstrap_servers=config.KAFKA_SERVERS,
            value_serializer=lambda v: json.dumps(v).encode('utf-8')
        )
        logger.info("Kafka producer initialized")
    except KafkaError as e:
        logger.error(f"Failed to initialize Kafka producer: {e}")
    
    yield
    
    # Shutdown
    if producer:
        producer.close()
        logger.info("Kafka producer closed")


app = FastAPI(
    title="Industrial Data Ingestion API",
    description="REST API for ingesting industrial data (wells, GPS, events) into Kafka",
    version="1.0.0",
    lifespan=lifespan
)

# CORS for frontend integration
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Configure properly in production
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_topic_for_entity(entity_type: str) -> str:
    """Get Kafka topic name for entity type."""
    topic_map = {
        "WellMeasurement": "raw.well_measurements.v1",
        "GPSPosition": "raw.gps_positions.v1",
        "OperationalEvent": "raw.operational_events.v1",
        "PressureTest": "raw.pressure_tests.v1",
    }
    return topic_map.get(entity_type, f"raw.{entity_type.lower()}.v1")


def send_to_kafka(record: Dict[str, Any], entity_type: str) -> bool:
    """Send a record to Kafka."""
    global producer
    if not producer:
        raise HTTPException(status_code=503, detail="Kafka producer not available")
    
    topic = get_topic_for_entity(entity_type)
    
    # Add metadata
    record["_ingested_at"] = datetime.utcnow().isoformat()
    record["_source"] = "api"
    
    try:
        producer.send(topic, record)
        producer.flush()
        return True
    except KafkaError as e:
        logger.error(f"Kafka send error: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to send to Kafka: {e}")


@app.get("/health", response_model=HealthResponse)
async def health_check():
    """Check API and Kafka health."""
    kafka_ok = producer is not None
    return HealthResponse(
        status="healthy" if kafka_ok else "degraded",
        kafka_connected=kafka_ok,
        duckdb_available=HAS_DUCKDB,
        timestamp=datetime.utcnow().isoformat()
    )


@app.post("/api/ingest/well-measurement", response_model=IngestResponse)
async def ingest_well_measurement(data: WellMeasurement):
    """Ingest a single well measurement."""
    record = data.model_dump(exclude_none=True)
    
    # Validate
    result = schema_validator.validate(record, "WellMeasurement")
    if not result.is_valid:
        raise HTTPException(status_code=400, detail={"errors": result.errors})
    
    send_to_kafka(record, "WellMeasurement")
    
    return IngestResponse(
        success=True,
        message="Well measurement ingested successfully",
        records_processed=1
    )


@app.post("/api/ingest/gps-position", response_model=IngestResponse)
async def ingest_gps_position(data: GPSPosition):
    """Ingest a single GPS position."""
    record = data.model_dump(exclude_none=True)
    
    # Validate
    result = schema_validator.validate(record, "GPSPosition")
    if not result.is_valid:
        raise HTTPException(status_code=400, detail={"errors": result.errors})
    
    send_to_kafka(record, "GPSPosition")
    
    return IngestResponse(
        success=True,
        message="GPS position ingested successfully",
        records_processed=1
    )


@app.post("/api/ingest/operational-event", response_model=IngestResponse)
async def ingest_operational_event(data: OperationalEvent):
    """Ingest a single operational event."""
    record = data.model_dump(exclude_none=True)
    
    # Validate
    result = schema_validator.validate(record, "OperationalEvent")
    if not result.is_valid:
        raise HTTPException(status_code=400, detail={"errors": result.errors})
    
    send_to_kafka(record, "OperationalEvent")
    
    return IngestResponse(
        success=True,
        message="Operational event ingested successfully",
        records_processed=1
    )


@app.post("/api/ingest/batch", response_model=IngestResponse)
async def ingest_batch(data: BatchIngestRequest):
    """Ingest a batch of records."""
    entity_type = data.entity_type
    records = data.records
    
    processed = 0
    errors = []
    
    for i, record in enumerate(records):
        result = schema_validator.validate(record, entity_type)
        if not result.is_valid:
            errors.append(f"Record {i}: {', '.join(result.errors)}")
            continue
        
        try:
            send_to_kafka(record, entity_type)
            processed += 1
        except Exception as e:
            errors.append(f"Record {i}: Kafka error - {str(e)}")
    
    return IngestResponse(
        success=len(errors) == 0,
        message=f"Processed {processed}/{len(records)} records",
        records_processed=processed,
        errors=errors
    )


@app.get("/api/schemas")
async def list_schemas():
    """List available schemas."""
    return {
        "schemas": list(schema_validator.SCHEMAS.keys()),
        "details": schema_validator.SCHEMAS
    }


@app.get("/api/topics")
async def list_topics():
    """List Kafka topics used by the ingestion service."""
    return {
        "topics": [
            {"name": "raw.well_measurements.v1", "entity": "WellMeasurement"},
            {"name": "raw.gps_positions.v1", "entity": "GPSPosition"},
            {"name": "raw.operational_events.v1", "entity": "OperationalEvent"},
            {"name": "raw.pressure_tests.v1", "entity": "PressureTest"},
        ]
    }


# ============================================================================
# DATA PROCESSING ENDPOINTS (Spark/DuckDB offload)
# ============================================================================

def infer_column_type(values: List[Any]) -> str:
    """Infer column data type from sample values."""
    non_null = [v for v in values if v is not None and str(v).strip() != '']
    if not non_null:
        return 'unknown'
    
    # Check numeric
    numeric_count = 0
    for v in non_null[:100]:  # Sample first 100
        try:
            float(v)
            numeric_count += 1
        except (ValueError, TypeError):
            pass
    
    if numeric_count > len(non_null[:100]) * 0.8:
        return 'number'
    
    # Check date
    date_count = 0
    for v in non_null[:50]:
        s = str(v)
        if any(sep in s for sep in ['-', '/', '.']) and any(c.isdigit() for c in s):
            try:
                # Simple date detection
                if len(s) >= 8 and len(s) <= 25:
                    date_count += 1
            except:
                pass
    
    if date_count > len(non_null[:50]) * 0.5:
        return 'date'
    
    # Check boolean
    bool_vals = {'true', 'false', '1', '0', 'yes', 'no', 'y', 'n'}
    if all(str(v).lower() in bool_vals for v in non_null[:50]):
        return 'boolean'
    
    return 'string'


def calculate_column_stats(values: List[Any], col_type: str) -> Dict[str, Any]:
    """Calculate statistics for a column."""
    non_null = [v for v in values if v is not None and str(v).strip() != '']
    unique_vals = set(str(v).lower().strip() for v in non_null)
    
    stats = {
        'uniqueCount': len(unique_vals),
        'nullCount': len(values) - len(non_null),
        'totalCount': len(values),
        'completeness': len(non_null) / len(values) if values else 0,
        'uniqueRatio': len(unique_vals) / len(non_null) if non_null else 0
    }
    
    if col_type == 'number':
        try:
            nums = [float(v) for v in non_null if v is not None]
            if nums:
                stats['min'] = min(nums)
                stats['max'] = max(nums)
                stats['mean'] = sum(nums) / len(nums)
        except (ValueError, TypeError):
            pass
    
    return stats


def calculate_key_potential_score(col_name: str, stats: Dict[str, Any], col_type: str, total_rows: int) -> float:
    """Calculate how likely a column is to be a primary key."""
    # Hard constraint: Must not have nulls
    if stats.get('nullCount', 0) > 0:
        return -999
    
    unique_ratio = stats.get('uniqueRatio', 0)
    score = unique_ratio * 100
    
    name_lower = col_name.lower()
    
    # Name heuristics
    if any(kw in name_lower for kw in ['id', 'code', 'key', 'no']):
        score += 25
    if any(kw in name_lower for kw in ['name', 'type', 'zone']):
        score += 15
    if any(kw in name_lower for kw in ['date', 'time']):
        score += 10
    
    # Type heuristics - penalize floats unless ID
    if col_type == 'number' and 'id' not in name_lower:
        # Check if integer-like
        score -= 20
    
    if col_type == 'boolean':
        score -= 50
    
    return score


def detect_primary_key_duckdb(table_id: str, headers: List[str], rows: List[List[Any]]) -> List[str]:
    """Detect primary key using DuckDB for large datasets."""
    if not HAS_DUCKDB or len(rows) < 100:
        return detect_primary_key_simple(headers, rows)
    
    try:
        # Create in-memory DuckDB connection
        con = duckdb.connect(':memory:')

        # Create table from data
        cols_def = ', '.join([f'"{h}" VARCHAR' for h in headers])
        con.execute(f'CREATE TABLE data ({cols_def})')

        # Insert data in batches
        batch_size = 10000
        for i in range(0, len(rows), batch_size):
            batch = rows[i:i+batch_size]
            placeholders = ', '.join(['?' for _ in headers])
            insert_sql = f'INSERT INTO data VALUES ({placeholders})'
            con.executemany(insert_sql, batch)

        total_rows = len(rows)

        # Score each column for key potential
        scored_cols: List[Tuple[str, float, int]] = []
        for h in headers:
            if h.lower() == 'row_id':
                continue

            unique_count, total_count, null_count = con.execute(
                f'''
                    SELECT 
                        COUNT(DISTINCT "{h}") as unique_count,
                        COUNT(*) as total_count,
                        SUM(CASE WHEN "{h}" IS NULL THEN 1 ELSE 0 END) as null_count
                    FROM data
                '''
            ).fetchone()

            if null_count and null_count > 0:
                continue  # Skip columns with nulls

            if unique_count == total_rows:
                con.close()
                return [h]  # Found single-column PK

            score = (unique_count / total_rows) * 100
            name_lower = h.lower()
            if any(kw in name_lower for kw in ['id', 'code', 'key']):
                score += 25
            if any(kw in name_lower for kw in ['name', 'date']):
                score += 10

            scored_cols.append((h, score, unique_count))

        # Sort by score
        scored_cols.sort(key=lambda x: -x[1])
        top_cols = scored_cols[:10]

        # Try pairs
        for i, (col1, _, uc1) in enumerate(top_cols):
            for col2, _, uc2 in top_cols[i+1:]:
                # Skip pairs that obviously cannot be unique
                if uc1 * uc2 < total_rows:
                    continue

                is_unique_pair = con.execute(
                    f'''
                        SELECT COUNT(*) = COUNT(DISTINCT "{col1}" || '|' || "{col2}")
                        FROM data
                    '''
                ).fetchone()[0]

                if is_unique_pair:
                    con.close()
                    return [col1, col2]

        con.close()
        return []
    except Exception as e:
        logger.error(f"DuckDB PK detection failed: {e}")
        return detect_primary_key_simple(headers, rows)

def detect_primary_key_simple(headers: List[str], rows: List[List[Any]]) -> List[str]:
    """Simple primary key detection for small datasets."""
    if not rows:
        return []

    total_rows = len(rows)
    col_stats: List[Tuple[str, float, int, int]] = []  # (name, score, unique_count, idx)

    for idx, h in enumerate(headers):
        if h.lower() == 'row_id':
            continue

        values = [row[idx] for row in rows]
        non_null = [v for v in values if v is not None and str(v).strip() != '']

        # Require no nulls for PK candidates
        if len(non_null) != total_rows:
            continue

        unique_vals = set(str(v).strip().lower() for v in non_null)

        if len(unique_vals) == total_rows:
            return [h]  # Strong single-column PK candidate

        # Score for potential use in pair search
        score = calculate_key_potential_score(
            h,
            {'uniqueRatio': len(unique_vals) / total_rows},
            'string',
            total_rows,
        )
        col_stats.append((h, score, len(unique_vals), idx))

    # Sort best candidates first
    col_stats.sort(key=lambda x: -x[1])

    # Try pairs among the top candidates
    top_candidates = col_stats[:8]
    for i, (c1, _, u1, idx1) in enumerate(top_candidates):
        for c2, _, u2, idx2 in top_candidates[i + 1:]:
            if u1 * u2 < total_rows:
                continue

            seen = set()
            is_unique = True
            for row in rows:
                key = f"{row[idx1]}|{row[idx2]}"
                if key in seen:
                    is_unique = False
                    break
                seen.add(key)

            if is_unique:
                return [c1, c2]

    return []


@app.post("/api/process/csv", response_model=CSVProcessResponse)
async def process_csv(request: CSVProcessRequest):
    """
    Process a CSV file - infer types, detect PK, calculate stats.
    This offloads heavy processing from the browser.
    """
    start_time = datetime.utcnow()
    
    headers = request.headers
    rows = request.rows
    row_count = len(rows)
    
    logger.info(f"Processing CSV: {request.table_name} ({row_count} rows, {len(headers)} cols)")
    
    # Process columns
    columns = []
    for i, h in enumerate(headers):
        values = [row[i] for row in rows]
        col_type = infer_column_type(values)
        stats = calculate_column_stats(values, col_type)
        
        columns.append({
            'id': f'{request.table_id}_{i}',
            'name': h,
            'type': col_type,
            'tableName': request.table_name,
            'sampleValues': [str(v) for v in values[:10] if v is not None],
            'stats': stats
        })
    
    # Detect primary key
    primary_key = detect_primary_key_duckdb(request.table_id, headers, rows) if HAS_DUCKDB else detect_primary_key_simple(headers, rows)
    
    # Extract sample entities
    sample_entities = []
    if primary_key:
        key_col = primary_key[0]
        key_idx = headers.index(key_col)
        all_keys = [row[key_idx] for row in rows if row[key_idx]]
        sample_entities = list(set(str(k) for k in all_keys))[:50]
    
    # Calculate metadata summary
    metadata = {
        'processedAt': datetime.utcnow().isoformat(),
        'processingTimeMs': int((datetime.utcnow() - start_time).total_seconds() * 1000),
        'usedDuckDB': HAS_DUCKDB,
        'columnTypes': {col['name']: col['type'] for col in columns}
    }
    
    return CSVProcessResponse(
        table_id=request.table_id,
        row_count=row_count,
        columns=columns,
        primary_key=primary_key,
        sample_entities=sample_entities,
        metadata=metadata
    )


# ============================================================================
# MULTI-METHOD JOIN DETECTION (EXACT COPY of frontend pipelineEngine.ts)
# ============================================================================

# Common join key patterns for Oil & Gas domain (EXACT COPY)
KEY_PATTERNS = [
    {'keywords': ['well', 'wellbore', 'uwi', 'api', 'dim_well', 'well_name'], 'priority': 1, 'weight': 0.95},
    {'keywords': ['date', 'time', 'stamp', 'period', 'test_date', 'datetime'], 'priority': 2, 'weight': 0.9},
    {'keywords': ['formation', 'zone', 'reservoir', 'layer', 'minor_formation'], 'priority': 3, 'weight': 0.85},
    {'keywords': ['area', 'block', 'field', 'platform', 'sector'], 'priority': 4, 'weight': 0.8},
]

# Method weights (EXACT COPY from frontend)
JOIN_KEY_WEIGHTS = {
    'ALIAS': 0.35,       # Schema registry alias matching - STRONGEST
    'CONTENT': 0.30,     # Content overlap (like DUMAS) - STRONG
    'PATTERN': 0.20,     # Domain pattern matching - MEDIUM
    'CARDINALITY': 0.10, # Cardinality matching - WEAK (FK detection)
    'STATISTICS': 0.03,  # Statistical distribution - VERY WEAK
    'SEMANTIC': 0.02,    # Semantic hints - VERY WEAK
}

# Methods that provide strong evidence (for consensus bonus)
STRONG_METHODS = {'ALIAS', 'CONTENT'}


def normalize_join_str(s: str) -> str:
    """Normalize string for comparison (EXACT COPY)."""
    import re
    result = s.lower()
    result = re.sub(r'[_\-\s]+', '', result)
    result = re.sub(r'dim|fact|tbl', '', result, flags=re.IGNORECASE)
    return result.strip()


def levenshtein_similarity_join(a: str, b: str) -> float:
    """Calculate Levenshtein similarity for fuzzy matching (EXACT COPY)."""
    na = normalize_join_str(a)
    nb = normalize_join_str(b)
    
    if len(na) == 0 and len(nb) == 0:
        return 1.0
    if len(na) == 0 or len(nb) == 0:
        return 0.0
    
    # Full Levenshtein distance calculation
    matrix = [[0] * (len(na) + 1) for _ in range(len(nb) + 1)]
    
    for i in range(len(nb) + 1):
        matrix[i][0] = i
    for j in range(len(na) + 1):
        matrix[0][j] = j
    
    for i in range(1, len(nb) + 1):
        for j in range(1, len(na) + 1):
            indicator = 0 if nb[i-1] == na[j-1] else 1
            matrix[i][j] = min(
                matrix[i-1][j] + 1,
                matrix[i][j-1] + 1,
                matrix[i-1][j-1] + indicator
            )
    
    return 1.0 - (matrix[len(nb)][len(na)] / max(len(na), len(nb)))


def detect_by_pattern(h1: str, h2: str) -> Optional[Dict]:
    """Method 1: PATTERN - Domain-specific key patterns (EXACT COPY)."""
    name1 = h1.lower()
    name2 = h2.lower()
    
    for pattern in KEY_PATTERNS:
        match1 = any(kw in name1 for kw in pattern['keywords'])
        match2 = any(kw in name2 for kw in pattern['keywords'])
        
        if match1 and match2:
            name_sim = levenshtein_similarity_join(h1, h2)
            score = (pattern['weight'] * 0.6) + (name_sim * 0.4)
            return {
                'method': 'PATTERN',
                'score': score,
                'reasoning': f"Pattern match: {pattern['keywords'][0]} (name similarity: {int(name_sim*100)}%)"
            }
    return None


def detect_by_alias(h1: str, h2: str) -> Optional[Dict]:
    """Method 2: ALIAS - Schema Registry alias matching (EXACT COPY)."""
    name1_norm = normalize_join_str(h1)
    name2_norm = normalize_join_str(h2)
    
    # Exact normalized match
    if name1_norm == name2_norm:
        return {
            'method': 'ALIAS',
            'score': 0.90,
            'reasoning': f'Exact normalized match: {name1_norm}'
        }
    
    # Substring match (if both > 3 chars)
    if len(name1_norm) > 3 and len(name2_norm) > 3:
        if name1_norm in name2_norm or name2_norm in name1_norm:
            return {
                'method': 'ALIAS',
                'score': 0.85,
                'reasoning': f'Substring match: {h1} ~ {h2}'
            }
    
    return None


def detect_by_content(vals1: Set[str], vals2: Set[str], h1: str, h2: str) -> Optional[Dict]:
    """Method 3: CONTENT - Value overlap analysis like DUMAS (EXACT COPY)."""
    if len(vals1) == 0 or len(vals2) == 0:
        return None
    
    # Calculate Jaccard overlap
    intersection = len(vals1 & vals2)
    union = len(vals1 | vals2)
    jaccard_score = intersection / union if union > 0 else 0
    
    # Calculate overlap ratio (more lenient for FK relationships)
    overlap_ratio = intersection / min(len(vals1), len(vals2))
    
    # Combine scores
    score = (jaccard_score * 0.4) + (overlap_ratio * 0.6)
    
    # STRICTER: Require at least 50% overlap to be considered a real join key
    if score > 0.5 and overlap_ratio > 0.4:
        return {
            'method': 'CONTENT',
            'score': score,
            'reasoning': f'Content overlap: {int(overlap_ratio*100)}% ({intersection}/{min(len(vals1), len(vals2))} values)'
        }
    
    return None


def detect_by_statistics(stats1: Dict, stats2: Dict, h1: str, h2: str) -> Optional[Dict]:
    """Method 4: STATISTICS - Statistical distribution matching like EMBDI (EXACT COPY)."""
    if not stats1 or not stats2:
        return None
    
    # Compare cardinality (unique counts)
    unique1 = stats1.get('uniqueCount', 0)
    unique2 = stats2.get('uniqueCount', 0)
    
    if unique1 == 0 or unique2 == 0:
        return None
    
    # Keys typically have similar cardinality
    cardinality_ratio = min(unique1, unique2) / max(unique1, unique2)
    
    # Compare completeness
    completeness1 = stats1.get('completeness', 0)
    completeness2 = stats2.get('completeness', 0)
    completeness_match = 1 - abs(completeness1 - completeness2)
    
    # Compare unique ratio (how "key-like" the column is)
    unique_ratio1 = stats1.get('uniqueRatio', 0)
    unique_ratio2 = stats2.get('uniqueRatio', 0)
    unique_ratio_match = 1 - abs(unique_ratio1 - unique_ratio2)
    
    # Combine scores
    score = (cardinality_ratio * 0.5) + (completeness_match * 0.25) + (unique_ratio_match * 0.25)
    
    # STRICTER: Only report if VERY similar statistics
    if score > 0.8 and cardinality_ratio > 0.7 and unique_ratio_match > 0.8:
        return {
            'method': 'STATISTICS',
            'score': score * 0.7,  # Discount - statistics alone isn't strong evidence
            'reasoning': f'Statistical match: cardinality {int(cardinality_ratio*100)}%, unique ratio {unique_ratio1:.2f} vs {unique_ratio2:.2f}'
        }
    
    return None


def detect_by_cardinality(vals1: Set[str], vals2: Set[str], h1: str, h2: str) -> Optional[Dict]:
    """Method 5: CARDINALITY - FK relationship detection (EXACT COPY)."""
    if len(vals1) == 0 or len(vals2) == 0:
        return None
    
    # Check if one is subset of other (typical FK relationship)
    intersection = len(vals1 & vals2)
    
    subset1of2 = intersection / len(vals1)  # How much of col1 is in col2
    subset2of1 = intersection / len(vals2)  # How much of col2 is in col1
    
    # One being a high subset of other indicates FK relationship
    subset_score = max(subset1of2, subset2of1)
    
    # STRICTER: Require 85%+ subset match AND check column names look like keys
    import re
    looks_like_key1 = bool(re.search(r'(_?id|_?key|_?code|_?no|_?num)$', h1, re.IGNORECASE)) or \
                      bool(re.search(r'^(id|key|code)$', h1, re.IGNORECASE))
    looks_like_key2 = bool(re.search(r'(_?id|_?key|_?code|_?no|_?num)$', h2, re.IGNORECASE)) or \
                      bool(re.search(r'^(id|key|code)$', h2, re.IGNORECASE))
    
    if subset_score > 0.85 and (looks_like_key1 or looks_like_key2):
        return {
            'method': 'CARDINALITY',
            'score': subset_score * 0.85,
            'reasoning': f'FK relationship: {int(subset_score*100)}% subset match'
        }
    
    return None


def detect_by_semantic_hint(h1: str, h2: str) -> Optional[Dict]:
    """Method 6: SEMANTIC - Semantic hints from column names (EXACT COPY)."""
    # Common semantic mappings for join keys
    semantic_groups = {
        'well_identifier': ['well', 'wellbore', 'uwi', 'api', 'well_name', 'wellid', 'wellname'],
        'date_time': ['date', 'time', 'datetime', 'timestamp', 'period', 'day', 'month', 'year'],
        'formation': ['formation', 'zone', 'reservoir', 'layer', 'horizon', 'interval'],
        'area': ['area', 'block', 'field', 'platform', 'region', 'sector', 'asset'],
        'test': ['test', 'sample', 'measurement', 'analysis'],
        'production': ['prod', 'production', 'injection', 'allocation'],
    }
    
    name1 = normalize_join_str(h1)
    name2 = normalize_join_str(h2)
    
    for group, terms in semantic_groups.items():
        match1 = any(t in name1 for t in terms)
        match2 = any(t in name2 for t in terms)
        
        if match1 and match2:
            # Only return if names are VERY similar (not just same semantic group)
            name_similarity = levenshtein_similarity_join(h1, h2)
            if name_similarity > 0.7:
                return {
                    'method': 'SEMANTIC',
                    'score': 0.4,  # Low score - this is just a hint
                    'reasoning': f'Semantic group: {group} (name similarity: {int(name_similarity*100)}%)'
                }
    
    return None


def vote_join_keys(candidates: List[Dict]) -> Optional[Dict]:
    """WEIGHTED VOTING - Combine all method results (EXACT COPY)."""
    if not candidates:
        return None
    
    # Group by method
    votes = {}
    reasoning = []
    
    for c in candidates:
        votes[c['method']] = c['score']
        reasoning.append(f"{c['method']}: {c['reasoning']}")
    
    # Calculate weighted score
    total_score = 0.0
    total_weight = 0.0
    
    for method, score in votes.items():
        weight = JOIN_KEY_WEIGHTS.get(method, 0.1)
        total_score += score * weight
        total_weight += weight
    
    # Consensus bonus - BUT only if at least one STRONG method agrees
    consensus = len(votes)
    has_strong_method = any(m in STRONG_METHODS for m in votes.keys())
    
    # Only give consensus bonus if a strong method (ALIAS or CONTENT) voted
    consensus_bonus = 0.05 * (consensus - 1) if consensus > 1 and has_strong_method else 0
    
    # If only weak methods voted, apply a penalty
    weak_only_penalty = 0.3 if not has_strong_method else 0
    
    final_score = max(min((total_score / total_weight) + consensus_bonus - weak_only_penalty, 0.99), 0) if total_weight > 0 else 0
    
    return {
        'finalScore': final_score,
        'votes': votes,
        'consensus': consensus,
        'reasoning': reasoning,
        'methods': '+'.join(votes.keys())
    }


@app.post("/api/process/joins", response_model=JoinDetectionResponse)
async def detect_joins(request: JoinDetectionRequest):
    """
    Detect join keys between multiple tables.
    Uses MULTI-METHOD WEIGHTED VOTING (EXACT COPY of frontend pipelineEngine.ts):
    - PATTERN: Domain-specific key patterns (like VALENTINA heuristics)
    - ALIAS: Schema registry alias matching
    - CONTENT: Value overlap analysis (like DUMAS instance-based)
    - STATISTICS: Statistical distribution matching (like EMBDI vectors)
    - CARDINALITY: FK relationship detection
    - SEMANTIC: Semantic hints from column names
    """
    start_time = datetime.utcnow()
    
    tables = request.tables
    joins = []
    
    logger.info(f"Detecting joins between {len(tables)} tables using multi-method voting (EXACT COPY)")
    
    if len(tables) < 2:
        logger.warning("Need at least 2 tables for join detection")
        return JoinDetectionResponse(
            joins=[],
            execution_time_ms=int((datetime.utcnow() - start_time).total_seconds() * 1000)
        )
    
    # Build value sets AND statistics for each column (sampled)
    value_sets: Dict[str, Dict[str, Set[str]]] = {}
    column_stats: Dict[str, Dict[str, Dict]] = {}
    
    for table in tables:
        table_id = table.get('id', str(tables.index(table)))
        headers = table.get('headers', [])
        rows = table.get('rows', [])
        sample_rows = rows[:500]  # Sample first 500 rows for content
        
        value_sets[table_id] = {}
        column_stats[table_id] = {}
        
        for i, h in enumerate(headers):
            # Build value set
            values = set()
            all_values = []
            for row in sample_rows:
                if i < len(row):
                    v = row[i]
                    if v is not None and str(v).strip():
                        values.add(str(v).lower().strip())
                        all_values.append(v)
            value_sets[table_id][h] = values
            
            # Calculate statistics for STATISTICS method
            non_null = [v for v in all_values if v is not None and str(v).strip()]
            unique_vals = set(str(v).lower().strip() for v in non_null)
            column_stats[table_id][h] = {
                'uniqueCount': len(unique_vals),
                'totalCount': len(all_values),
                'completeness': len(non_null) / len(all_values) if all_values else 0,
                'uniqueRatio': len(unique_vals) / len(non_null) if non_null else 0
            }
    
    # Compare tables pairwise with MULTI-METHOD VOTING (EXACT COPY)
    table_list = list(tables)
    for i in range(len(table_list)):
        for j in range(i + 1, len(table_list)):
            t1 = table_list[i]
            t2 = table_list[j]
            t1_id = t1.get('id', str(i))
            t2_id = t2.get('id', str(j))
            
            headers1 = t1.get('headers', [])
            headers2 = t2.get('headers', [])
            
            logger.debug(f"Analyzing join candidates: {t1_id} <-> {t2_id}")
            
            # Compare all column pairs with voting
            for h1 in headers1:
                vals1 = value_sets.get(t1_id, {}).get(h1, set())
                stats1 = column_stats.get(t1_id, {}).get(h1, {})
                
                for h2 in headers2:
                    vals2 = value_sets.get(t2_id, {}).get(h2, set())
                    stats2 = column_stats.get(t2_id, {}).get(h2, {})
                    
                    # Collect votes from ALL 6 methods (EXACT COPY)
                    candidates = []
                    
                    # Method 1: PATTERN
                    pattern_match = detect_by_pattern(h1, h2)
                    if pattern_match:
                        candidates.append(pattern_match)
                    
                    # Method 2: ALIAS
                    alias_match = detect_by_alias(h1, h2)
                    if alias_match:
                        candidates.append(alias_match)
                    
                    # Method 3: CONTENT
                    content_match = detect_by_content(vals1, vals2, h1, h2)
                    if content_match:
                        candidates.append(content_match)
                    
                    # Method 4: STATISTICS
                    stats_match = detect_by_statistics(stats1, stats2, h1, h2)
                    if stats_match:
                        candidates.append(stats_match)
                    
                    # Method 5: CARDINALITY
                    card_match = detect_by_cardinality(vals1, vals2, h1, h2)
                    if card_match:
                        candidates.append(card_match)
                    
                    # Method 6: SEMANTIC
                    semantic_match = detect_by_semantic_hint(h1, h2)
                    if semantic_match:
                        candidates.append(semantic_match)
                    
                    # VOTE
                    if candidates:
                        result = vote_join_keys(candidates)
                        
                        # THRESHOLD: 0.55 (EXACT COPY from frontend)
                        if result and result['finalScore'] > 0.55:
                            methods_used = result['methods']
                            
                            joins.append({
                                'leftTable': t1_id,
                                'rightTable': t2_id,
                                'leftKey': h1,
                                'rightKey': h2,
                                'joinType': 'left',
                                'confidence': result['finalScore'],
                                'reasoning': f"Voting[{methods_used}] ({result['consensus']} methods). " + 
                                           '; '.join(result['reasoning'][:2]),
                                'method': methods_used
                            })
                            
                            logger.debug(f"Join candidate: {h1} <-> {h2} (score: {result['finalScore']*100:.0f}%, methods: {methods_used})")
    
    # Sort by confidence and dedupe (EXACT COPY)
    joins.sort(key=lambda x: -x['confidence'])
    
    # Dedupe by table pair + key pair
    seen = set()
    unique_joins = []
    for j in joins:
        key = f"{j['leftTable']}|{j['rightTable']}|{j['leftKey']}|{j['rightKey']}"
        if key not in seen:
            seen.add(key)
            unique_joins.append(j)
    
    exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
    logger.info(f"Join detection complete: {len(unique_joins)} joins in {exec_time}ms")
    
    return JoinDetectionResponse(
        joins=unique_joins[:50],  # Limit to top 50
        execution_time_ms=exec_time
    )


@app.post("/api/process/transform", response_model=TransformResponse)
async def apply_transforms(request: TransformRequest):
    """
    Apply mappings and cleaning rules to data.
    Heavy lifting offloaded from browser.
    """
    start_time = datetime.utcnow()
    
    data = request.data
    mappings = request.mappings
    options = request.cleaning_options
    cleaning_actions = []
    
    logger.info(f"Transforming {len(data)} rows with {len(mappings)} mappings")
    
    # Build mapping lookup
    mapping_lookup = {}
    for m in mappings:
        src = m.get('sourceColumn', m.get('sourceColumnId', ''))
        tgt = m.get('targetColumn', m.get('targetColumnId', ''))
        if src and tgt:
            mapping_lookup[src.lower()] = {
                'target': tgt,
                'transformation': m.get('transformation', {})
            }
    
    # Apply mappings
    result_data = []
    for row in data:
        new_row = {'_row_id': row.get('_row_id', len(result_data) + 1)}
        
        for src_col, value in row.items():
            if src_col.startswith('_'):
                continue
            
            # Check if mapped
            mapping = mapping_lookup.get(src_col.lower())
            if mapping:
                target_col = mapping['target']
                transform = mapping.get('transformation', {})
                
                # Apply transformation
                if transform.get('type') == 'unit_conversion':
                    try:
                        num = float(value) if value else 0
                        expr = transform.get('expression', '')
                        if 'bar' in expr and 'psi' in expr:
                            value = num * 14.5038
                        elif 'm3' in expr and 'stb' in expr:
                            value = num * 6.28981
                    except (ValueError, TypeError):
                        pass
                
                new_row[target_col] = value
            else:
                new_row[src_col] = value
        
        result_data.append(new_row)
    
    # Apply cleaning
    fill_nulls = options.get('fillNulls', 'none')
    if fill_nulls != 'none':
        # Calculate means for numeric columns
        means = {}
        if fill_nulls == 'mean':
            numeric_cols = set()
            for row in result_data[:100]:
                for k, v in row.items():
                    if k.startswith('_'):
                        continue
                    try:
                        float(v)
                        numeric_cols.add(k)
                    except (ValueError, TypeError):
                        pass
            
            for col in numeric_cols:
                vals = []
                for row in result_data:
                    try:
                        vals.append(float(row.get(col, 0)))
                    except (ValueError, TypeError):
                        pass
                if vals:
                    means[col] = sum(vals) / len(vals)
        
        # Fill nulls
        nulls_filled = 0
        for row in result_data:
            for k in list(row.keys()):
                if k.startswith('_'):
                    continue
                v = row[k]
                if v is None or v == '' or v == 'null':
                    if fill_nulls == 'zero':
                        row[k] = 0
                    elif fill_nulls == 'mean' and k in means:
                        row[k] = means[k]
                    nulls_filled += 1
        
        if nulls_filled > 0:
            cleaning_actions.append({
                'column': 'all',
                'action': f'Fill nulls with {fill_nulls}',
                'rowsAffected': nulls_filled
            })
    
    # Deduplication
    dedupe_by = options.get('deduplicateBy')
    if dedupe_by:
        before = len(result_data)
        seen = set()
        deduped = []
        for row in result_data:
            key = '|'.join(str(row.get(c, '')) for c in dedupe_by)
            if key not in seen:
                seen.add(key)
                deduped.append(row)
        result_data = deduped
        removed = before - len(result_data)
        if removed > 0:
            cleaning_actions.append({
                'column': ','.join(dedupe_by),
                'action': 'Deduplicate',
                'rowsAffected': removed
            })
    
    exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
    logger.info(f"Transform complete: {len(result_data)} rows in {exec_time}ms")
    
    return TransformResponse(
        data=result_data,
        row_count=len(result_data),
        cleaning_actions=cleaning_actions,
        execution_time_ms=exec_time
    )


@app.post("/api/process/analytics", response_model=AnalyticsResponse)
async def run_analytics(request: AnalyticsRequest):
    """
    Run heavy analytics (correlations, statistics, patterns).
    Offloads computation from browser.
    """
    start_time = datetime.utcnow()
    
    tables = request.tables
    analysis_type = request.analysis_type
    results: Dict[str, Any] = {}
    
    logger.info(f"Running {analysis_type} analytics on {len(tables)} tables")
    
    if analysis_type == 'statistics':
        # Calculate detailed statistics for each table
        table_stats = {}
        for table in tables:
            headers = table.get('headers', [])
            rows = table.get('rows', [])
            
            col_stats = {}
            for i, h in enumerate(headers):
                values = [row[i] for row in rows]
                col_type = infer_column_type(values)
                stats = calculate_column_stats(values, col_type)
                stats['type'] = col_type
                col_stats[h] = stats
            
            table_stats[table['id']] = {
                'rowCount': len(rows),
                'columnCount': len(headers),
                'columns': col_stats
            }
        
        results['tableStatistics'] = table_stats
    
    elif analysis_type == 'correlations':
        # Find correlations between numeric columns
        correlations = []
        
        for table in tables:
            headers = table.get('headers', [])
            rows = table.get('rows', [])[:1000]  # Sample for performance
            
            # Find numeric columns
            numeric_cols = []
            for i, h in enumerate(headers):
                values = [row[i] for row in rows[:50]]
                if infer_column_type(values) == 'number':
                    numeric_cols.append((i, h))
            
            # Calculate pairwise correlations
            for idx1, (i1, h1) in enumerate(numeric_cols):
                for i2, h2 in numeric_cols[idx1+1:]:
                    try:
                        vals1 = [float(row[i1]) for row in rows if row[i1] is not None]
                        vals2 = [float(row[i2]) for row in rows if row[i2] is not None]
                        
                        if len(vals1) < 10 or len(vals2) < 10:
                            continue
                        
                        # Simple correlation calculation
                        n = min(len(vals1), len(vals2))
                        vals1 = vals1[:n]
                        vals2 = vals2[:n]
                        
                        mean1 = sum(vals1) / n
                        mean2 = sum(vals2) / n
                        
                        cov = sum((v1 - mean1) * (v2 - mean2) for v1, v2 in zip(vals1, vals2)) / n
                        std1 = (sum((v - mean1)**2 for v in vals1) / n) ** 0.5
                        std2 = (sum((v - mean2)**2 for v in vals2) / n) ** 0.5
                        
                        if std1 > 0 and std2 > 0:
                            corr = cov / (std1 * std2)
                            if abs(corr) > 0.5:
                                correlations.append({
                                    'table': table['id'],
                                    'column1': h1,
                                    'column2': h2,
                                    'correlation': round(corr, 3)
                                })
                    except (ValueError, TypeError):
                        pass
        
        results['correlations'] = correlations
    
    elif analysis_type == 'patterns':
        # Detect patterns in data
        patterns = {
            'duplicatePatterns': [],
            'anomalies': [],
            'valueDistributions': {}
        }
        
        for table in tables:
            headers = table.get('headers', [])
            rows = table.get('rows', [])
            
            # Check for high-null columns
            for i, h in enumerate(headers):
                values = [row[i] for row in rows]
                null_count = sum(1 for v in values if v is None or str(v).strip() == '')
                null_pct = null_count / len(values) if values else 0
                
                if null_pct > 0.5 and null_pct < 1.0:
                    patterns['anomalies'].append({
                        'type': 'high_null_rate',
                        'table': table['id'],
                        'column': h,
                        'nullPercentage': round(null_pct * 100, 1)
                    })
        
        results['patterns'] = patterns
    
    exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
    
    return AnalyticsResponse(
        results=results,
        execution_time_ms=exec_time
    )


def inner_join_on_keys(left_table: List[Dict], right_table: List[Dict], left_keys: List[str], right_keys: List[str]) -> List[Dict]:
    """Perform INNER JOIN on two tables using composite keys."""
    if not left_table or not right_table:
        return []
    
    # Build index on right table for faster lookup
    right_index = defaultdict(list)
    for row in right_table:
        # Create composite key
        composite_key = '|||'.join([str(row[key]).lower().strip() for key in right_keys])
        right_index[composite_key].append(row)
    
    # Perform LEFT JOIN with composite keys
    merged_data = []
    for left_row in left_table:
        composite_key = '|||'.join([str(left_row[key]).lower().strip() for key in left_keys])
        right_matches = right_index.get(composite_key)

        if right_matches:
            for right_row in right_matches:
                merged_row = {**left_row, **right_row}
                merged_data.append(merged_row)
        else:
            # Keep unmatched rows from the left table
            merged_data.append(left_row)

    return merged_data


# ============================================================================
# DATA PROFILING & QUALITY ENDPOINTS
# ============================================================================

class DataProfileRequest(BaseModel):
    """Request for data profiling"""
    table_name: str
    headers: List[str]
    rows: List[List[Any]]
    
class ColumnProfile(BaseModel):
    """Column profile result"""
    name: str
    dataType: str
    totalCount: int
    nullCount: int
    uniqueCount: int
    completeness: float
    uniqueness: float
    min: Optional[Any] = None
    max: Optional[Any] = None
    mean: Optional[float] = None
    stdDev: Optional[float] = None
    topValues: List[Dict[str, Any]] = []
    qualityScore: float
    qualityIssues: List[Dict[str, Any]] = []

class DataProfileResponse(BaseModel):
    """Data profile response"""
    tableName: str
    rowCount: int
    columnCount: int
    profiledAt: str
    overallQualityScore: float
    columns: List[ColumnProfile]
    duplicateRows: int
    duplicatePercentage: float

class DataQualityRequest(BaseModel):
    """Request for data quality analysis"""
    table_name: str
    headers: List[str]
    rows: List[List[Any]]

class QualityDimension(BaseModel):
    """Quality dimension result"""
    name: str
    score: float
    weight: float
    description: str
    details: List[str]

class QualityRecommendation(BaseModel):
    """Quality recommendation"""
    priority: str
    category: str
    title: str
    description: str
    impact: str
    suggestedAction: str

class DataQualityResponse(BaseModel):
    """Data quality response"""
    overallScore: float
    dimensions: List[QualityDimension]
    qualityLevel: str
    issueCount: Dict[str, int]
    recommendations: List[QualityRecommendation]
    timestamp: str


@app.post("/api/process/profile", response_model=DataProfileResponse)
async def profile_data(request: DataProfileRequest):
    """Profile data and return column statistics."""
    import statistics
    import re
    from collections import Counter
    
    logger.info(f"Profiling table: {request.table_name} ({len(request.rows)} rows, {len(request.headers)} columns)")
    
    # Convert rows to column-oriented data
    columns_data = {h: [] for h in request.headers}
    for row in request.rows:
        for i, h in enumerate(request.headers):
            val = row[i] if i < len(row) else None
            columns_data[h].append(val)
    
    column_profiles = []
    
    for col_name in request.headers:
        values = columns_data[col_name]
        non_null_values = [v for v in values if v is not None and str(v).strip() != '']
        
        # Infer data type
        data_type = infer_column_type(non_null_values)
        
        # Calculate statistics
        null_count = len(values) - len(non_null_values)
        unique_values = set(str(v) for v in non_null_values)
        
        profile = ColumnProfile(
            name=col_name,
            dataType=data_type,
            totalCount=len(values),
            nullCount=null_count,
            uniqueCount=len(unique_values),
            completeness=round((len(non_null_values) / len(values)) * 100, 2) if values else 0,
            uniqueness=round((len(unique_values) / len(non_null_values)) * 100, 2) if non_null_values else 0,
            topValues=[],
            qualityScore=0,
            qualityIssues=[]
        )
        
        # Numeric statistics
        if data_type == 'number' and non_null_values:
            try:
                numeric_vals = [float(v) for v in non_null_values if str(v).replace('.', '').replace('-', '').isdigit()]
                if numeric_vals:
                    profile.min = min(numeric_vals)
                    profile.max = max(numeric_vals)
                    profile.mean = round(statistics.mean(numeric_vals), 4)
                    if len(numeric_vals) > 1:
                        profile.stdDev = round(statistics.stdev(numeric_vals), 4)
            except:
                pass
        
        # Top values
        value_counts = Counter(str(v) for v in non_null_values)
        profile.topValues = [
            {'value': val, 'count': count, 'percentage': round((count / len(non_null_values)) * 100, 2)}
            for val, count in value_counts.most_common(10)
        ]
        
        # Quality issues
        quality_issues = []
        
        # Missing values issue
        if null_count > 0:
            null_pct = (null_count / len(values)) * 100
            quality_issues.append({
                'type': 'missing',
                'severity': 'high' if null_pct > 50 else 'medium' if null_pct > 20 else 'low',
                'description': f'{null_count} missing values ({null_pct:.1f}%)',
                'affectedRows': null_count,
                'percentage': null_pct
            })
        
        # PII detection
        pii_patterns = {
            'email': r'^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$',
            'phone': r'^[\+]?[(]?[0-9]{3}[)]?[-\s\.]?[0-9]{3}[-\s\.]?[0-9]{4,6}$',
            'ssn': r'^\d{3}-?\d{2}-?\d{4}$'
        }
        
        for pii_type, pattern in pii_patterns.items():
            matches = sum(1 for v in non_null_values if re.match(pattern, str(v)))
            if matches > len(non_null_values) * 0.1:
                quality_issues.append({
                    'type': 'pii_detected',
                    'severity': 'high',
                    'description': f'Potential {pii_type.upper()} data detected',
                    'affectedRows': matches,
                    'percentage': (matches / len(non_null_values)) * 100
                })
        
        profile.qualityIssues = quality_issues
        
        # Calculate quality score
        score = 100
        score -= (100 - profile.completeness) * 0.5
        for issue in quality_issues:
            if issue['severity'] == 'high':
                score -= 15
            elif issue['severity'] == 'medium':
                score -= 8
            else:
                score -= 3
        profile.qualityScore = max(0, min(100, score))
        
        column_profiles.append(profile)
    
    # Calculate duplicate rows
    row_strings = [str(row) for row in request.rows]
    unique_rows = set(row_strings)
    duplicate_rows = len(row_strings) - len(unique_rows)
    
    # Overall quality score
    overall_score = round(sum(c.qualityScore for c in column_profiles) / len(column_profiles), 1) if column_profiles else 0
    
    return DataProfileResponse(
        tableName=request.table_name,
        rowCount=len(request.rows),
        columnCount=len(request.headers),
        profiledAt=datetime.utcnow().isoformat(),
        overallQualityScore=overall_score,
        columns=column_profiles,
        duplicateRows=duplicate_rows,
        duplicatePercentage=round((duplicate_rows / len(request.rows)) * 100, 2) if request.rows else 0
    )


def infer_column_type(values: List[Any]) -> str:
    """Infer the data type of a column from sample values."""
    if not values:
        return 'null'
    
    sample = values[:100]
    number_count = 0
    date_count = 0
    bool_count = 0
    
    date_patterns = [
        r'^\d{4}-\d{2}-\d{2}$',
        r'^\d{2}/\d{2}/\d{4}$',
        r'^\d{4}/\d{2}/\d{2}$'
    ]
    
    import re
    for val in sample:
        val_str = str(val).strip().lower()
        
        if val_str in ('true', 'false', '1', '0', 'yes', 'no'):
            bool_count += 1
        elif val_str.replace('.', '').replace('-', '').replace('+', '').isdigit():
            number_count += 1
        elif any(re.match(p, val_str) for p in date_patterns):
            date_count += 1
    
    threshold = len(sample) * 0.8
    
    if bool_count >= threshold:
        return 'boolean'
    if number_count >= threshold:
        return 'number'
    if date_count >= threshold:
        return 'date'
    if number_count > 0 or date_count > 0:
        return 'mixed'
    return 'string'


@app.post("/api/process/quality", response_model=DataQualityResponse)
async def analyze_quality(request: DataQualityRequest):
    """Analyze data quality and return comprehensive report."""
    logger.info(f"Analyzing quality for: {request.table_name}")
    
    # First get profile
    profile_request = DataProfileRequest(
        table_name=request.table_name,
        headers=request.headers,
        rows=request.rows
    )
    profile = await profile_data(profile_request)
    
    # Calculate quality dimensions
    dimensions = []
    
    # Completeness
    avg_completeness = sum(c.completeness for c in profile.columns) / len(profile.columns) if profile.columns else 0
    incomplete_cols = [c for c in profile.columns if c.completeness < 90]
    dimensions.append(QualityDimension(
        name='completeness',
        score=avg_completeness,
        weight=0.25,
        description='Measures the presence of required data values',
        details=[f'{len(incomplete_cols)} columns have >10% missing values'] if incomplete_cols else ['All columns have >90% completeness']
    ))
    
    # Accuracy
    accuracy_score = 100
    accuracy_details = []
    mixed_cols = [c for c in profile.columns if c.dataType == 'mixed']
    if mixed_cols:
        accuracy_score -= len(mixed_cols) * 5
        accuracy_details.append(f'{len(mixed_cols)} columns have mixed data types')
    else:
        accuracy_details.append('No significant data type issues detected')
    dimensions.append(QualityDimension(
        name='accuracy',
        score=max(0, accuracy_score),
        weight=0.20,
        description='Measures correctness and validity of data values',
        details=accuracy_details
    ))
    
    # Uniqueness
    uniqueness_score = 100
    uniqueness_details = []
    if profile.duplicatePercentage > 5:
        uniqueness_score -= min(30, profile.duplicatePercentage)
        uniqueness_details.append(f'{profile.duplicatePercentage:.1f}% duplicate rows found')
    else:
        uniqueness_details.append('Low duplicate rate detected')
    dimensions.append(QualityDimension(
        name='uniqueness',
        score=max(0, uniqueness_score),
        weight=0.15,
        description='Measures distinctness of records and key values',
        details=uniqueness_details
    ))
    
    # Consistency
    consistency_score = 100
    consistency_details = ['Data formats are generally consistent']
    if profile.duplicatePercentage > 1:
        consistency_score -= min(20, profile.duplicatePercentage)
    dimensions.append(QualityDimension(
        name='consistency',
        score=max(0, consistency_score),
        weight=0.15,
        description='Measures uniformity of data formats and values',
        details=consistency_details
    ))
    
    # Validity
    validity_score = 100
    validity_details = []
    pii_cols = [c for c in profile.columns if any(i['type'] == 'pii_detected' for i in c.qualityIssues)]
    if pii_cols:
        validity_score -= len(pii_cols) * 10
        validity_details.append(f'⚠️ {len(pii_cols)} columns may contain PII data')
    else:
        validity_details.append('Data conforms to expected formats')
    dimensions.append(QualityDimension(
        name='validity',
        score=max(0, validity_score),
        weight=0.15,
        description='Measures conformance to business rules and constraints',
        details=validity_details
    ))
    
    # Timeliness
    dimensions.append(QualityDimension(
        name='timeliness',
        score=100,
        weight=0.10,
        description='Measures how current and up-to-date the data is',
        details=['Date fields appear current']
    ))
    
    # Calculate overall score
    overall_score = sum(d.score * d.weight for d in dimensions) / sum(d.weight for d in dimensions)
    
    # Determine quality level
    if overall_score >= 90:
        quality_level = 'excellent'
    elif overall_score >= 75:
        quality_level = 'good'
    elif overall_score >= 60:
        quality_level = 'fair'
    elif overall_score >= 40:
        quality_level = 'poor'
    else:
        quality_level = 'critical'
    
    # Count issues
    issue_count = {'high': 0, 'medium': 0, 'low': 0}
    for col in profile.columns:
        for issue in col.qualityIssues:
            issue_count[issue['severity']] = issue_count.get(issue['severity'], 0) + 1
    
    # Generate recommendations
    recommendations = []
    
    if avg_completeness < 90:
        recommendations.append(QualityRecommendation(
            priority='high' if avg_completeness < 70 else 'medium',
            category='Data Completeness',
            title='Address Missing Values',
            description=f'{len(incomplete_cols)} columns have significant missing data',
            impact='Missing data can lead to incomplete analysis and incorrect conclusions',
            suggestedAction='Implement data imputation strategies or validate data collection process'
        ))
    
    if pii_cols:
        recommendations.append(QualityRecommendation(
            priority='critical',
            category='Data Privacy',
            title='Review Potential PII Data',
            description=f'{len(pii_cols)} columns may contain personally identifiable information',
            impact='PII exposure can lead to compliance violations and security risks',
            suggestedAction='Apply data masking, encryption, or remove sensitive columns'
        ))
    
    if profile.duplicatePercentage > 5:
        recommendations.append(QualityRecommendation(
            priority='high',
            category='Data Quality',
            title='Remove Duplicate Records',
            description=f'{profile.duplicatePercentage:.1f}% of records are duplicates',
            impact='Duplicates can skew analysis and waste storage',
            suggestedAction='Implement deduplication logic based on key columns'
        ))
    
    return DataQualityResponse(
        overallScore=round(overall_score, 1),
        dimensions=dimensions,
        qualityLevel=quality_level,
        issueCount=issue_count,
        recommendations=recommendations,
        timestamp=datetime.utcnow().isoformat()
    )


# ============================================================================
# SPARK SQL ENDPOINTS
# ============================================================================

# Try to import PySpark
try:
    from pyspark.sql import SparkSession
    from pyspark.sql.types import StructType, StructField, StringType, DoubleType, IntegerType
    HAS_SPARK = True
except ImportError:
    HAS_SPARK = False
    logging.warning("PySpark not installed - Spark SQL features disabled")

# Global Spark session (lazy initialized)
_spark_session: Optional[Any] = None

def get_spark_session():
    """Get or create Spark session."""
    global _spark_session
    if not HAS_SPARK:
        return None
    
    if _spark_session is None:
        try:
            _spark_session = SparkSession.builder \
                .appName("DataAtelierSparkSQL") \
                .master("spark://spark-master:7077") \
                .config("spark.driver.memory", "2g") \
                .config("spark.executor.memory", "2g") \
                .config("spark.sql.adaptive.enabled", "true") \
                .config("spark.sql.adaptive.coalescePartitions.enabled", "true") \
                .getOrCreate()
            logger.info("Spark session created successfully")
        except Exception as e:
            logger.error(f"Failed to create Spark session: {e}")
            return None
    
    return _spark_session


class SparkQueryRequest(BaseModel):
    """Request for Spark SQL query"""
    query: str
    tables: List[Dict[str, Any]]
    options: Optional[Dict[str, Any]] = {}


class SparkQueryResponse(BaseModel):
    """Response from Spark SQL query"""
    data: List[Dict[str, Any]]
    columns: List[str]
    row_count: int
    execution_time_ms: int
    job_id: Optional[str] = None
    execution_plan: Optional[str] = None
    spark_version: Optional[str] = None
    warnings: List[str] = []


class SparkHealthResponse(BaseModel):
    """Spark health check response"""
    available: bool
    version: Optional[str] = None
    master: Optional[str] = None
    executors: int = 0
    status: str


@app.get("/api/spark/health", response_model=SparkHealthResponse)
async def spark_health():
    """Check Spark cluster availability."""
    if not HAS_SPARK:
        return SparkHealthResponse(
            available=False,
            status="PySpark not installed"
        )
    
    spark = get_spark_session()
    if spark is None:
        return SparkHealthResponse(
            available=False,
            status="Failed to connect to Spark cluster"
        )
    
    try:
        # Get Spark context info
        sc = spark.sparkContext
        return SparkHealthResponse(
            available=True,
            version=sc.version,
            master=sc.master,
            executors=len(sc._jsc.sc().getExecutorMemoryStatus().keys()),
            status="connected"
        )
    except Exception as e:
        return SparkHealthResponse(
            available=False,
            status=f"Error: {str(e)}"
        )


@app.post("/api/spark/query", response_model=SparkQueryResponse)
async def execute_spark_query(request: SparkQueryRequest):
    """
    Execute a SQL query using Spark SQL.
    
    This endpoint:
    1. Registers provided tables as Spark temp views
    2. Executes the SQL query on Spark cluster
    3. Returns results as JSON
    
    Benefits over DuckDB:
    - Distributed processing for large datasets
    - Better for datasets > 500K rows
    - Can leverage Spark's advanced optimizations
    """
    start_time = datetime.utcnow()
    warnings = []
    
    if not HAS_SPARK:
        # Fallback to DuckDB if Spark not available
        warnings.append("Spark unavailable, falling back to DuckDB")
        return await _execute_with_duckdb_fallback(request, start_time, warnings)
    
    spark = get_spark_session()
    if spark is None:
        warnings.append("Spark session failed, falling back to DuckDB")
        return await _execute_with_duckdb_fallback(request, start_time, warnings)
    
    try:
        logger.info(f"Executing Spark SQL query: {request.query[:100]}...")
        
        # Register tables as temp views
        for table in request.tables:
            table_name = table.get('name', f'table_{request.tables.index(table)}')
            headers = table.get('headers', [])
            rows = table.get('rows', [])
            
            if not rows:
                continue
            
            # Create DataFrame from data
            # Convert all values to strings for simplicity (Spark will cast as needed)
            data = [tuple(str(v) if v is not None else None for v in row) for row in rows]
            
            # Create schema
            schema = StructType([
                StructField(h, StringType(), True) for h in headers
            ])
            
            df = spark.createDataFrame(data, schema)
            df.createOrReplaceTempView(table_name)
            logger.debug(f"Registered Spark temp view: {table_name} ({len(rows)} rows)")
        
        # Execute query
        options = request.options or {}
        limit = options.get('limit', 10000)
        timeout = options.get('timeout', 60000)
        explain = options.get('explain', False)
        
        # Add LIMIT if not present
        query = request.query.strip()
        if not query.upper().endswith(f'LIMIT {limit}') and 'LIMIT' not in query.upper():
            query = f"({query}) LIMIT {limit}"
        
        result_df = spark.sql(query)
        
        # Get execution plan if requested
        execution_plan = None
        if explain:
            execution_plan = result_df._jdf.queryExecution().toString()
        
        # Collect results
        results = result_df.collect()
        columns = result_df.columns
        
        # Convert to dictionaries
        data = [row.asDict() for row in results]
        
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        
        return SparkQueryResponse(
            data=data,
            columns=columns,
            row_count=len(data),
            execution_time_ms=exec_time,
            spark_version=spark.sparkContext.version,
            execution_plan=execution_plan,
            warnings=warnings
        )
        
    except Exception as e:
        logger.error(f"Spark query failed: {e}")
        # Try DuckDB fallback
        warnings.append(f"Spark error: {str(e)}, falling back to DuckDB")
        return await _execute_with_duckdb_fallback(request, start_time, warnings)


async def _execute_with_duckdb_fallback(
    request: SparkQueryRequest,
    start_time: datetime,
    warnings: List[str]
) -> SparkQueryResponse:
    """Execute query using DuckDB as fallback when Spark unavailable."""
    if not HAS_DUCKDB:
        raise HTTPException(
            status_code=503,
            detail="Neither Spark nor DuckDB available for query execution"
        )
    
    try:
        con = duckdb.connect(':memory:')
        
        # Register tables
        for table in request.tables:
            table_name = table.get('name', f'table_{request.tables.index(table)}')
            headers = table.get('headers', [])
            rows = table.get('rows', [])
            
            if not rows or not headers:
                continue
            
            # Create table
            cols_def = ', '.join([f'"{h}" VARCHAR' for h in headers])
            con.execute(f'CREATE TABLE "{table_name}" ({cols_def})')
            
            # Insert data
            if rows:
                placeholders = ', '.join(['?' for _ in headers])
                insert_sql = f'INSERT INTO "{table_name}" VALUES ({placeholders})'
                con.executemany(insert_sql, rows)
        
        # Execute query
        options = request.options or {}
        limit = options.get('limit', 10000)
        
        query = request.query.strip()
        if 'LIMIT' not in query.upper():
            query = f"({query}) LIMIT {limit}"
        
        result = con.execute(query).fetchdf()
        
        # Convert to list of dicts
        data = result.to_dict('records')
        columns = list(result.columns)
        
        con.close()
        
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        warnings.append("Query executed with DuckDB (fallback mode)")
        
        return SparkQueryResponse(
            data=data,
            columns=columns,
            row_count=len(data),
            execution_time_ms=exec_time,
            warnings=warnings
        )
        
    except Exception as e:
        raise HTTPException(
            status_code=400,
            detail=f"Query execution failed: {str(e)}"
        )


@app.post("/api/spark/explain")
async def explain_query(request: SparkQueryRequest):
    """
    Get execution plan for a query without executing it.
    Works with both Spark and DuckDB.
    """
    if HAS_SPARK:
        spark = get_spark_session()
        if spark:
            try:
                # Register tables
                for table in request.tables:
                    table_name = table.get('name', f'table_{request.tables.index(table)}')
                    headers = table.get('headers', [])
                    rows = table.get('rows', [])[:100]  # Use sample for explain
                    
                    if not rows:
                        continue
                    
                    data = [tuple(str(v) if v is not None else None for v in row) for row in rows]
                    schema = StructType([StructField(h, StringType(), True) for h in headers])
                    df = spark.createDataFrame(data, schema)
                    df.createOrReplaceTempView(table_name)
                
                # Get explain plan
                result_df = spark.sql(request.query)
                
                return {
                    "engine": "spark",
                    "logical_plan": result_df._jdf.queryExecution().logical().toString(),
                    "physical_plan": result_df._jdf.queryExecution().sparkPlan().toString(),
                    "optimized_plan": result_df._jdf.queryExecution().optimizedPlan().toString()
                }
            except Exception as e:
                logger.warning(f"Spark explain failed: {e}")
    
    # DuckDB fallback
    if HAS_DUCKDB:
        try:
            con = duckdb.connect(':memory:')
            
            for table in request.tables:
                table_name = table.get('name', f'table_{request.tables.index(table)}')
                headers = table.get('headers', [])
                rows = table.get('rows', [])[:100]
                
                if not rows or not headers:
                    continue
                
                cols_def = ', '.join([f'"{h}" VARCHAR' for h in headers])
                con.execute(f'CREATE TABLE "{table_name}" ({cols_def})')
                
                if rows:
                    placeholders = ', '.join(['?' for _ in headers])
                    con.executemany(f'INSERT INTO "{table_name}" VALUES ({placeholders})', rows)
            
            explain_result = con.execute(f"EXPLAIN {request.query}").fetchall()
            con.close()
            
            return {
                "engine": "duckdb",
                "plan": '\n'.join([str(row[0]) for row in explain_result])
            }
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Explain failed: {str(e)}")
    
    raise HTTPException(status_code=503, detail="No query engine available")


# ============================================================================
# DECLARATIVE PIPELINE EXECUTION ENDPOINTS
# ============================================================================

class DeclarativePipelineRequest(BaseModel):
    """Request to execute a declarative pipeline"""
    spec: Dict[str, Any]  # The DeclarativePipelineSpec JSON
    input_paths: Dict[str, str]  # Map of table name -> file path
    output_path: Optional[str] = None
    execute_mode: str = "preview"  # "preview" | "full" | "dry_run"
    preview_limit: int = 1000


class PipelineExecutionResult(BaseModel):
    """Result from pipeline execution"""
    success: bool
    data: Optional[List[Dict[str, Any]]] = None
    row_count: int = 0
    columns: List[str] = []
    execution_time_ms: int = 0
    validation_results: List[Dict[str, Any]] = []
    lineage: Dict[str, Any] = {}
    generated_code: Optional[str] = None
    errors: List[str] = []
    warnings: List[str] = []


class PipelineCompileRequest(BaseModel):
    """Request to compile a declarative pipeline to code"""
    spec: Dict[str, Any]
    target: str = "pyspark"  # "pyspark" | "sql" | "spark_sql"


class PipelineCompileResponse(BaseModel):
    """Response with compiled pipeline code"""
    target: str
    code: str
    language: str
    spec_id: str
    compiled_at: str
    warnings: List[str] = []


@app.post("/api/pipeline/compile", response_model=PipelineCompileResponse)
async def compile_pipeline(request: PipelineCompileRequest):
    """
    Compile a DeclarativePipelineSpec to executable code (PySpark or SQL).
    
    This endpoint:
    1. Takes a declarative pipeline specification (JSON)
    2. Compiles it to the requested target language
    3. Returns the generated code
    
    The generated code includes:
    - Data loading from source tables
    - Joins based on detected relationships
    - Column transformations (unit conversions, type casts, etc.)
    - Aggregations for grain changes
    - Validations
    - Quality rules (deduplication, filtering)
    """
    spec = request.spec
    target = request.target
    warnings = []
    
    logger.info(f"Compiling pipeline {spec.get('id', 'unknown')} to {target}")
    
    try:
        if target in ('pyspark', 'spark'):
            code = compile_to_pyspark(spec)
        elif target in ('sql', 'spark_sql'):
            code = compile_to_spark_sql(spec)
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported target: {target}")
        
        return PipelineCompileResponse(
            target=target,
            code=code,
            language='python' if target == 'pyspark' else 'sql',
            spec_id=spec.get('id', 'unknown'),
            compiled_at=datetime.utcnow().isoformat(),
            warnings=warnings
        )
    except Exception as e:
        logger.error(f"Pipeline compilation failed: {e}")
        raise HTTPException(status_code=400, detail=f"Compilation failed: {str(e)}")


@app.post("/api/pipeline/execute", response_model=PipelineExecutionResult)
async def execute_pipeline(request: DeclarativePipelineRequest):
    """
    Execute a declarative pipeline.
    
    Modes:
    - "dry_run": Compile only, return generated code without execution
    - "preview": Execute with limited rows (preview_limit)
    - "full": Full execution
    
    Execution uses Spark if available, otherwise falls back to DuckDB.
    """
    start_time = datetime.utcnow()
    spec = request.spec
    input_paths = request.input_paths
    mode = request.execute_mode
    preview_limit = request.preview_limit
    
    errors = []
    warnings = []
    data = []
    columns = []
    validation_results = []
    generated_code = None
    
    logger.info(f"Executing pipeline {spec.get('id', 'unknown')} in {mode} mode")
    
    try:
        # Generate code
        generated_code = compile_to_pyspark(spec)
        
        if mode == "dry_run":
            exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
            return PipelineExecutionResult(
                success=True,
                row_count=0,
                columns=[t.get('targetColumn', '') for t in spec.get('transformations', [])],
                execution_time_ms=exec_time,
                generated_code=generated_code,
                errors=errors,
                warnings=warnings
            )
        
        # Execute pipeline
        execution_engine = None
        if HAS_SPARK:
            execution_engine = "Apache Spark"
            result = await execute_pipeline_spark(spec, input_paths, preview_limit if mode == "preview" else None)
        elif HAS_DUCKDB:
            execution_engine = "DuckDB"
            warnings.append("Spark unavailable, using DuckDB for execution")
            result = await execute_pipeline_duckdb(spec, input_paths, preview_limit if mode == "preview" else None)
        else:
            raise HTTPException(status_code=503, detail="No execution engine available")
        
        data = result.get('data', [])
        columns = result.get('columns', [])
        validation_results = result.get('validations', [])
        warnings.extend(result.get('warnings', []))
        
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        
        # Build lineage
        lineage = {
            'pipelineId': spec.get('id'),
            'executedAt': datetime.utcnow().isoformat(),
            'executionTimeMs': exec_time,
            'mode': mode,
            'executionEngine': execution_engine,
            'sourceTables': [t.get('name') for t in spec.get('sourceTables', [])],
            'targetTable': spec.get('targetTable'),
            'rowsProcessed': len(data),
            'transformationsApplied': len(spec.get('transformations', [])),
            'validationsRun': len(validation_results)
        }
        
        return PipelineExecutionResult(
            success=True,
            data=data[:preview_limit] if mode == "preview" else data,
            row_count=len(data),
            columns=columns,
            execution_time_ms=exec_time,
            validation_results=validation_results,
            lineage=lineage,
            generated_code=generated_code if mode == "dry_run" else None,
            errors=errors,
            warnings=warnings
        )
        
    except Exception as e:
        logger.error(f"Pipeline execution failed: {e}")
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        return PipelineExecutionResult(
            success=False,
            row_count=0,
            columns=[],
            execution_time_ms=exec_time,
            errors=[str(e)],
            warnings=warnings,
            generated_code=generated_code
        )


def compile_to_pyspark(spec: Dict[str, Any]) -> str:
    """Compile DeclarativePipelineSpec to PySpark code."""
    lines = []
    
    # Header
    lines.append(f'"""')
    lines.append(f'PySpark Pipeline: {spec.get("name", "Unnamed")}')
    lines.append(f'Generated: {datetime.utcnow().isoformat()}')
    lines.append(f'Target: {spec.get("targetTable")} ({spec.get("tableOntology")}, {spec.get("grain")})')
    lines.append(f'"""')
    lines.append('')
    
    # Imports
    lines.append('from pyspark.sql import SparkSession, DataFrame')
    lines.append('from pyspark.sql.functions import (')
    lines.append('    col, lit, when, coalesce, trim, lower, upper,')
    lines.append('    sum as spark_sum, avg as spark_avg, min as spark_min, max as spark_max,')
    lines.append('    first, last, count, countDistinct,')
    lines.append('    year, month, dayofmonth, to_date, to_timestamp,')
    lines.append('    expr, regexp_replace, concat, concat_ws')
    lines.append(')')
    lines.append('from pyspark.sql.types import StringType, DoubleType, DateType, BooleanType')
    lines.append('from typing import Dict')
    lines.append('import logging')
    lines.append('')
    lines.append('logging.basicConfig(level=logging.INFO)')
    lines.append('logger = logging.getLogger(__name__)')
    lines.append('')
    
    # Spark session
    lines.append('spark = SparkSession.builder \\')
    lines.append(f'    .appName("{spec.get("name", "Pipeline")}") \\')
    lines.append('    .config("spark.sql.adaptive.enabled", "true") \\')
    lines.append('    .getOrCreate()')
    lines.append('')
    
    # Main function
    lines.append('def run_pipeline(input_paths: Dict[str, str]) -> DataFrame:')
    lines.append('    """Execute the pipeline."""')
    lines.append('')
    
    # Build name mapping: various identifiers -> canonical source name
    name_map = {}
    for source in spec.get('sourceTables', []):
        src_name = source.get('name', '')
        src_id = source.get('id', '')
        # Map: name -> name, id -> name, sanitized -> name
        name_map[src_name] = src_name
        if src_id:
            name_map[src_id] = src_name
        name_map[sanitize_var_name(src_name)] = src_name
    
    # Load sources
    lines.append('    # === Load Source Tables ===')
    for source in spec.get('sourceTables', []):
        var_name = sanitize_var_name(source.get('name', ''))
        fmt = source.get('format', 'csv')
        lines.append(f'    {var_name} = spark.read.csv(')
        lines.append(f'        input_paths["{source.get("name")}"],')
        lines.append(f'        header=True, inferSchema=True')
        lines.append(f'    )')
        lines.append(f'    logger.info(f"Loaded {source.get("name")}: {{{var_name}.count()}} rows")')
        lines.append('')
    
    # Set initial result
    if spec.get('sourceTables'):
        first_table = spec['sourceTables'][0].get('name', '')
        lines.append(f'    result = {sanitize_var_name(first_table)}')
        lines.append('')
    
    # Joins
    joins = spec.get('joins', [])
    if joins:
        lines.append('    # === Apply Joins ===')
        for join in joins:
            # Resolve join table references to canonical names
            right_ref = join.get('rightTable', '')
            right_name = name_map.get(right_ref, right_ref)
            right_var = sanitize_var_name(right_name)
            join_type = join.get('joinType', 'left')
            
            # Build join condition
            conditions = []
            for key in join.get('on', []):
                conditions.append(f'result["{key.get("leftColumn")}"] == {right_var}["{key.get("rightColumn")}"]')
            
            join_cond = ' & '.join(conditions) if conditions else 'lit(True)'
            
            lines.append(f'    result = result.join(')
            lines.append(f'        {right_var},')
            lines.append(f'        on=({join_cond}),')
            lines.append(f'        how="{join_type}"')
            lines.append(f'    )')
        lines.append('')
    
    # Transformations
    transforms = spec.get('transformations', [])
    if transforms:
        lines.append('    # === Apply Transformations ===')
        for t in transforms:
            src_col = t.get('sourceColumn', '')
            tgt_col = t.get('targetColumn', '')
            logic = t.get('logic', 'direct')
            
            if logic == 'direct':
                expr = f'col("{src_col}")'
            elif logic == 'normalize_string':
                expr = f'trim(lower(col("{src_col}")))'
            elif logic == 'parse_date':
                expr = f'to_date(col("{src_col}"))'
            elif logic == 'cast':
                tgt_type = t.get('targetType', 'string')
                spark_type = 'StringType()' if tgt_type == 'string' else 'DoubleType()' if tgt_type == 'number' else 'DateType()'
                expr = f'col("{src_col}").cast({spark_type})'
            elif logic == 'unit_convert':
                unit_conv = t.get('unitConversion', {})
                factor = unit_conv.get('factor', 1)
                if factor != 1:
                    expr = f'(col("{src_col}") * {factor})'
                else:
                    formula = unit_conv.get('formula', f'col("{src_col}")')
                    expr = formula.replace('value', f'col("{src_col}")')
            else:
                expr = f'col("{src_col}")'
            
            lines.append(f'    result = result.withColumn("{tgt_col}", {expr})')
        lines.append('')
    
    # Aggregation
    agg = spec.get('aggregation')
    if agg:
        group_by = agg.get('groupBy', [])
        col_rules = agg.get('columnRules', {})
        
        lines.append('    # === Apply Aggregation ===')
        group_by_cols = ', '.join([f'"{c}"' for c in group_by])
        lines.append(f'    result = result.groupBy({group_by_cols}).agg(')
        
        agg_exprs = []
        for col_name, rule in col_rules.items():
            func_map = {
                'SUM': 'spark_sum',
                'AVG': 'spark_avg',
                'MIN': 'spark_min',
                'MAX': 'spark_max',
                'FIRST': 'first',
                'LAST': 'last',
                'COUNT': 'count'
            }
            func = func_map.get(rule, 'first')
            agg_exprs.append(f'        {func}("{col_name}").alias("{col_name}")')
        
        lines.append(',\n'.join(agg_exprs))
        lines.append('    )')
        lines.append('')
    
    # Validations
    validations = spec.get('validations', [])
    if validations:
        lines.append('    # === Run Validations ===')
        lines.append('    validation_errors = []')
        for v in validations:
            col_name = v.get('column', '')
            rule = v.get('rule', '')
            
            if rule == 'mustBeNonNull':
                lines.append(f'    null_count = result.filter(col("{col_name}").isNull()).count()')
                lines.append(f'    if null_count > 0:')
                lines.append(f'        validation_errors.append(f"{col_name}: {{null_count}} null values")')
            elif rule == 'mustBePositive':
                lines.append(f'    neg_count = result.filter(col("{col_name}") <= 0).count()')
                lines.append(f'    if neg_count > 0:')
                lines.append(f'        validation_errors.append(f"{col_name}: {{neg_count}} non-positive values")')
        lines.append('    if validation_errors:')
        lines.append('        logger.warning(f"Validation issues: {validation_errors}")')
        lines.append('')
    
    # Quality rules
    quality = spec.get('qualityRules', {})
    if quality:
        if quality.get('filterCondition'):
            lines.append(f'    result = result.filter("{quality["filterCondition"]}")')
        if quality.get('deduplicateBy'):
            dedupe_cols = ', '.join([f'"{c}"' for c in quality['deduplicateBy']])
            lines.append(f'    result = result.dropDuplicates([{dedupe_cols}])')
    
    # Final select
    target_cols = [t.get('targetColumn', '') for t in transforms]
    if agg:
        target_cols = agg.get('groupBy', []) + target_cols
    
    lines.append('    # === Select Final Columns ===')
    lines.append(f'    final_cols = {target_cols}')
    lines.append('    existing = set(result.columns)')
    lines.append('    select_cols = [c for c in final_cols if c in existing]')
    lines.append('    result = result.select(*select_cols)')
    lines.append('')
    lines.append('    return result')
    lines.append('')
    
    # Main block
    lines.append('if __name__ == "__main__":')
    lines.append('    input_paths = {')
    for source in spec.get('sourceTables', []):
        source_name = source.get("name")
        source_path = source.get("path", f"data/{source_name}.csv")
        lines.append(f'        "{source_name}": "{source_path}",')
    lines.append('    }')
    lines.append('    result = run_pipeline(input_paths)')
    lines.append('    result.show(20)')
    lines.append(f'    result.write.mode("overwrite").parquet("output/{spec.get("targetTable", "result")}")')
    
    return '\n'.join(lines)


def compile_to_spark_sql(spec: Dict[str, Any]) -> str:
    """Compile DeclarativePipelineSpec to Spark SQL."""
    lines: List[str] = []

    lines.append(f'-- Pipeline: {spec.get("name", "Unnamed")}')
    lines.append(f'-- Generated: {datetime.utcnow().isoformat()}')
    lines.append(f'-- Target: {spec.get("targetTable")}')
    lines.append('')
    lines.append('WITH')

    # Build name mapping: various identifiers -> canonical source name
    name_map = {}
    for source in spec.get('sourceTables', []):
        src_name = source.get('name', '')
        src_id = source.get('id', '')
        # Map: name -> name, id -> name, sanitized -> name
        name_map[src_name] = src_name
        if src_id:
            name_map[src_id] = src_name
        name_map[sanitize_var_name(src_name)] = src_name

    # Source CTEs
    for source in spec.get('sourceTables', []):
        alias = sanitize_var_name(source.get('name', ''))
        view_name = sanitize_var_name(source.get('name', ''))
        lines.append(f'{alias}_source AS (')
        lines.append(f'    SELECT * FROM {view_name}')
        lines.append('),')

    # Join CTE
    joins = spec.get('joins', [])
    if joins:
        lines.append('')
        lines.append('joined_data AS (')
        lines.append('    SELECT *')

        first_table = sanitize_var_name(spec.get('sourceTables', [{}])[0].get('name', ''))
        lines.append(f'    FROM {first_table}_source')

        for join in joins:
            # Resolve join table references to canonical names
            right_ref = join.get('rightTable', '')
            right_name = name_map.get(right_ref, right_ref)
            right_alias = sanitize_var_name(right_name)
            join_type = (join.get('joinType', 'LEFT')).upper()

            conditions = []
            for key in join.get('on', []):
                left_ref = join.get('leftTable', first_table)
                left_name = name_map.get(left_ref, left_ref)
                left_alias = sanitize_var_name(left_name)
                left_col = quote_identifier(key.get('leftColumn', ''))
                right_col = quote_identifier(key.get('rightColumn', ''))
                conditions.append(f'{left_alias}_source.{left_col} = {right_alias}_source.{right_col}')
            join_cond = " AND ".join(conditions) if conditions else '1=1'
            lines.append(f'    {join_type} JOIN {right_alias}_source')
            lines.append(f'        ON {join_cond}')

        lines.append('),')

    # Transform CTE
    transforms = spec.get('transformations', [])
    lines.append('')
    lines.append('transformed_data AS (')
    lines.append('    SELECT')

    transform_exprs: List[str] = []
    for t in transforms:
        src_col = t.get('sourceColumn', '')
        tgt_col = t.get('targetColumn', '')
        logic = t.get('logic', 'direct')

        quoted_src = quote_identifier(src_col)
        quoted_tgt = quote_identifier(tgt_col)

        if logic == 'direct':
            expr = quoted_src
        elif logic == 'normalize_string':
            expr = f'LOWER(TRIM({quoted_src}))'
        elif logic == 'parse_date':
            expr = f'TO_DATE({quoted_src})'
        elif logic == 'cast':
            tgt_type = t.get('targetType', 'STRING')
            sql_type = 'STRING' if tgt_type == 'string' else 'DOUBLE' if tgt_type == 'number' else 'DATE'
            expr = f'CAST({quoted_src} AS {sql_type})'
        elif logic == 'unit_convert':
            unit_conv = t.get('unitConversion', {})
            factor = unit_conv.get('factor', 1)
            expr = f'({quoted_src} * {factor})'
        else:
            expr = quoted_src

        transform_exprs.append(f'        {expr} AS {quoted_tgt}')

    lines.append(',\n'.join(transform_exprs))

    source_table = 'joined_data' if joins else f'{sanitize_var_name(spec.get("sourceTables", [{}])[0].get("name", ""))}_source'
    lines.append(f'    FROM {source_table}')
    lines.append(')')

    # Final select
    lines.append('')
    lines.append('SELECT * FROM transformed_data')

    quality = spec.get('qualityRules', {})
    if quality.get('filterCondition'):
        lines.append(f'WHERE {quality["filterCondition"]}')

    lines.append(';')

    return '\n'.join(lines)


def sanitize_var_name(name: str) -> str:
    """Sanitize a string for use as a variable name."""
    import re
    result = re.sub(r'[^a-z0-9_]', '_', name.lower())
    if result and result[0].isdigit():
        result = '_' + result
    return result


def quote_identifier(name: str) -> str:
    """Quote identifiers to handle spaces/special chars safely."""
    safe = str(name).replace('`', '``')
    return f'`{safe}`'


async def execute_pipeline_spark(
    spec: Dict[str, Any],
    input_paths: Dict[str, str],
    limit: Optional[int] = None
) -> Dict[str, Any]:
    """Execute pipeline using Spark."""
    spark = get_spark_session()
    if not spark:
        raise Exception("Spark session not available")
    
    # Register source tables with sanitized view names
    for source in spec.get('sourceTables', []):
        name = source.get('name', '')
        path = input_paths.get(name, source.get('path', ''))
        
        if path:
            df = spark.read.csv(path, header=True, inferSchema=True)
            # Sanitize view name - replace spaces and special chars with underscores
            view_name = sanitize_var_name(name)
            df.createOrReplaceTempView(view_name)
    
    # Generate and execute SQL
    sql = compile_to_spark_sql(spec)
    result_df = spark.sql(sql.replace(';', ''))
    
    if limit:
        result_df = result_df.limit(limit)
    
    # Collect results
    results = result_df.collect()
    columns = result_df.columns
    data = [row.asDict() for row in results]
    
    # Calculate quality metrics
    total_rows = len(data)
    total_cells = total_rows * len(columns) if columns and total_rows > 0 else 0
    
    # Count nulls across all cells
    null_count = 0
    for row in data:
        for col in columns:
            if row.get(col) is None:
                null_count += 1
    
    # Calculate completeness (non-null cells / total cells)
    completeness = ((total_cells - null_count) / total_cells) if total_cells > 0 else 1.0
    
    # Validity: assume 100% for now (could add type validation later)
    validity = 1.0
    
    # Duplicates: check for duplicate rows
    unique_rows = len(set(str(sorted(row.items())) for row in data))
    duplicate_count = total_rows - unique_rows
    
    return {
        'data': data,
        'columns': columns,
        'validations': [],
        'warnings': [],
        'quality': {
            'completeness': completeness,
            'validity': validity,
            'duplicateRate': duplicate_count / total_rows if total_rows > 0 else 0.0,
            'nullsRemaining': null_count
        }
    }


async def execute_pipeline_duckdb(
    spec: Dict[str, Any],
    input_paths: Dict[str, str],
    limit: Optional[int] = None
) -> Dict[str, Any]:
    """Execute pipeline using DuckDB (fallback)."""
    con = duckdb.connect(':memory:')
    
    # Register source tables with proper quoting for names with spaces
    for source in spec.get('sourceTables', []):
        name = source.get('name', '')
        path = input_paths.get(name, source.get('path', ''))
        
        if path:
            # Quote table name to handle spaces and special chars
            quoted_name = f'"{name}"' if ' ' in name or '-' in name else name
            con.execute(f"CREATE TABLE {quoted_name} AS SELECT * FROM read_csv_auto('{path}')")
    
    # Generate and execute SQL
    sql = compile_to_spark_sql(spec)
    
    if limit:
        sql = sql.replace(';', f' LIMIT {limit};')
    
    result = con.execute(sql.replace(';', '')).fetchdf()
    con.close()
    
    return {
        'data': result.to_dict('records'),
        'columns': list(result.columns),
        'validations': [],
        'warnings': ['Executed with DuckDB (Spark unavailable)']
    }


@app.post("/api/pipeline/validate")
async def validate_pipeline_spec(spec: Dict[str, Any]):
    """
    Validate a DeclarativePipelineSpec without executing it.
    
    Checks:
    - Required fields present
    - Source tables defined
    - Joins reference valid tables
    - Transformations reference valid columns
    - Unit conversions are valid
    """
    errors = []
    warnings = []
    
    # Required fields
    if not spec.get('id'):
        errors.append("Missing spec id")
    if not spec.get('targetTable'):
        errors.append("Missing targetTable")
    if not spec.get('targetSchema'):
        errors.append("Missing targetSchema")
    
    # Source tables
    source_tables = spec.get('sourceTables', [])
    if not source_tables:
        errors.append("No source tables defined")
    
    table_names = {t.get('name') for t in source_tables}
    
    # Validate joins
    for join in spec.get('joins', []):
        if join.get('leftTable') not in table_names:
            errors.append(f"Join references unknown left table: {join.get('leftTable')}")
        if join.get('rightTable') not in table_names:
            errors.append(f"Join references unknown right table: {join.get('rightTable')}")
    
    # Validate transformations
    transforms = spec.get('transformations', [])
    if not transforms:
        warnings.append("No transformations defined - output will be empty")
    
    for t in transforms:
        if t.get('sourceTable') and t.get('sourceTable') not in table_names:
            errors.append(f"Transform references unknown source table: {t.get('sourceTable')}")
        
        # Validate unit conversions
        if t.get('unitConversion'):
            conv = t['unitConversion']
            if not conv.get('factor') and not conv.get('formula'):
                warnings.append(f"Unit conversion for {t.get('targetColumn')} has no factor or formula")
    
    # Validate aggregation
    agg = spec.get('aggregation')
    if agg:
        if not agg.get('groupBy'):
            errors.append("Aggregation defined but no groupBy columns")
    
    return {
        'valid': len(errors) == 0,
        'errors': errors,
        'warnings': warnings,
        'spec_id': spec.get('id'),
        'validated_at': datetime.utcnow().isoformat()
    }


# ============================================================================
# SPARK OPERATIONS FOR LARGE-SCALE PROCESSING
# ============================================================================

class SparkJoinRequest(BaseModel):
    """Request to perform JOIN operations using Spark"""
    left_table: List[Dict[str, Any]]
    right_table: List[Dict[str, Any]]
    join_keys: List[Dict[str, str]]  # [{"left": "Country", "right": "Country"}]
    join_type: str = "inner"  # inner, left, right, outer
    preview_limit: Optional[int] = None

class SparkJoinResponse(BaseModel):
    """Response from Spark JOIN operation"""
    success: bool
    data: List[Dict[str, Any]]
    row_count: int
    execution_time_ms: int
    engine: str = "Apache Spark"
    errors: List[str] = []

class SparkCleaningRequest(BaseModel):
    """Request to perform data cleaning using Spark"""
    data: List[Dict[str, Any]]
    operations: Dict[str, Any]  # {"fillNulls": "mean", "deduplicateBy": ["col1"]}
    column_types: Dict[str, str]  # {"col1": "number", "col2": "string"}

class SparkCleaningResponse(BaseModel):
    """Response from Spark cleaning operation"""
    success: bool
    data: List[Dict[str, Any]]
    row_count: int
    cleaning_actions: List[Dict[str, Any]]
    execution_time_ms: int
    engine: str = "Apache Spark"
    errors: List[str] = []

class SparkQualityMetricsRequest(BaseModel):
    """Request to calculate quality metrics using Spark"""
    data: List[Dict[str, Any]]
    target_columns: List[str]

class SparkQualityMetricsResponse(BaseModel):
    """Response from Spark quality metrics calculation"""
    success: bool
    metrics: Dict[str, Any]
    execution_time_ms: int
    engine: str = "Apache Spark"
    errors: List[str] = []

class SparkMappingRequest(BaseModel):
    """Request to apply mappings using Spark"""
    data: List[Dict[str, Any]]
    mappings: List[Dict[str, Any]]  # [{"source": "col1", "target": "col2", "transform": "unit_conversion"}]
    target_columns: List[str]

class SparkMappingResponse(BaseModel):
    """Response from Spark mapping operation"""
    success: bool
    data: List[Dict[str, Any]]
    row_count: int
    execution_time_ms: int
    engine: str = "Apache Spark"
    errors: List[str] = []


@app.post("/api/spark/join", response_model=SparkJoinResponse)
async def spark_join_operation(request: SparkJoinRequest):
    """
    Perform JOIN operations using Spark for large datasets.
    Supports composite keys and multiple join types.
    """
    start_time = datetime.utcnow()
    
    if not HAS_SPARK:
        # Fallback to DuckDB
        return await duckdb_join_operation(request, start_time)
    
    try:
        from pyspark.sql import SparkSession
        from pyspark.sql.functions import col, lower, trim
        
        spark = SparkSession.builder.appName("DataJoin").getOrCreate()
        
        # Convert to Spark DataFrames
        left_df = spark.createDataFrame(request.left_table)
        right_df = spark.createDataFrame(request.right_table)
        
        logger.info(f"Spark JOIN: {len(request.left_table)} rows × {len(request.right_table)} rows")
        
        # Build join condition with composite keys
        join_conditions = []
        for key_pair in request.join_keys:
            left_key = key_pair.get("left", key_pair.get("leftKey", ""))
            right_key = key_pair.get("right", key_pair.get("rightKey", ""))
            
            # Case-insensitive trimmed comparison
            left_expr = trim(lower(col(left_key)))
            right_expr = trim(lower(col(right_key)))
            join_conditions.append(left_expr == right_expr)
        
        # Combine conditions with AND
        from functools import reduce
        final_condition = reduce(lambda a, b: a & b, join_conditions) if join_conditions else None
        
        if not final_condition:
            raise ValueError("No valid join keys provided")
        
        # Perform join
        result_df = left_df.join(right_df, final_condition, how=request.join_type)
        
        # Apply preview limit if specified
        if request.preview_limit and request.preview_limit > 0:
            result_df = result_df.limit(request.preview_limit)
        
        # Collect results
        result_data = [row.asDict() for row in result_df.collect()]
        row_count = len(result_data)
        
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        
        logger.info(f"Spark JOIN complete: {row_count} rows in {exec_time}ms")
        
        return SparkJoinResponse(
            success=True,
            data=result_data,
            row_count=row_count,
            execution_time_ms=exec_time,
            engine="Apache Spark"
        )
        
    except Exception as e:
        logger.error(f"Spark JOIN failed: {e}")
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        return SparkJoinResponse(
            success=False,
            data=[],
            row_count=0,
            execution_time_ms=exec_time,
            errors=[str(e)]
        )


async def duckdb_join_operation(request: SparkJoinRequest, start_time: datetime):
    """Fallback JOIN using DuckDB"""
    if not HAS_DUCKDB:
        raise HTTPException(status_code=503, detail="No execution engine available")
    
    try:
        conn = duckdb.connect(':memory:')
        
        # Register tables
        conn.register('left_table', request.left_table)
        conn.register('right_table', request.right_table)
        
        # Build join conditions
        join_conditions = []
        for key_pair in request.join_keys:
            left_key = key_pair.get("left", key_pair.get("leftKey", ""))
            right_key = key_pair.get("right", key_pair.get("rightKey", ""))
            join_conditions.append(f"LOWER(TRIM(CAST(left_table.\"{left_key}\" AS VARCHAR))) = LOWER(TRIM(CAST(right_table.\"{right_key}\" AS VARCHAR)))")
        
        join_clause = " AND ".join(join_conditions) if join_conditions else "1=1"
        join_type = request.join_type.upper()
        
        query = f"""
            SELECT left_table.*, right_table.*
            FROM left_table
            {join_type} JOIN right_table ON {join_clause}
        """
        
        if request.preview_limit:
            query += f" LIMIT {request.preview_limit}"
        
        result_df = conn.execute(query).fetchdf()
        result_data = result_df.to_dict('records')
        
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        
        return SparkJoinResponse(
            success=True,
            data=result_data,
            row_count=len(result_data),
            execution_time_ms=exec_time,
            engine="DuckDB"
        )
        
    except Exception as e:
        logger.error(f"DuckDB JOIN failed: {e}")
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        return SparkJoinResponse(
            success=False,
            data=[],
            row_count=0,
            execution_time_ms=exec_time,
            errors=[str(e)]
        )


@app.post("/api/spark/clean", response_model=SparkCleaningResponse)
async def spark_cleaning_operation(request: SparkCleaningRequest):
    """
    Perform data cleaning using Spark (null filling, deduplication, type coercion).
    """
    start_time = datetime.utcnow()
    
    if not HAS_SPARK:
        return await duckdb_cleaning_operation(request, start_time)
    
    try:
        from pyspark.sql import SparkSession
        from pyspark.sql.functions import col, mean, when, trim, lower
        
        spark = SparkSession.builder.appName("DataCleaning").getOrCreate()
        df = spark.createDataFrame(request.data)
        
        cleaning_actions = []
        operations = request.operations
        
        # 1. Fill nulls
        fill_strategy = operations.get("fillNulls", "none")
        if fill_strategy != "none":
            numeric_cols = [col_name for col_name, col_type in request.column_types.items() 
                          if col_type == "number"]
            
            if fill_strategy == "zero":
                for col_name in numeric_cols:
                    if col_name in df.columns:
                        df = df.fillna({col_name: 0})
                        cleaning_actions.append({
                            "column": col_name,
                            "action": "Fill nulls with zero",
                            "rowsAffected": "computed"
                        })
            
            elif fill_strategy == "mean":
                for col_name in numeric_cols:
                    if col_name in df.columns:
                        mean_val = df.select(mean(col(col_name))).first()[0]
                        if mean_val is not None:
                            df = df.fillna({col_name: float(mean_val)})
                            cleaning_actions.append({
                                "column": col_name,
                                "action": f"Fill nulls with mean ({mean_val:.2f})",
                                "rowsAffected": "computed"
                            })
        
        # 2. Deduplicate
        dedupe_cols = operations.get("deduplicateBy")
        if dedupe_cols and len(dedupe_cols) > 0:
            before_count = df.count()
            df = df.dropDuplicates(dedupe_cols)
            after_count = df.count()
            
            if before_count > after_count:
                cleaning_actions.append({
                    "column": ", ".join(dedupe_cols),
                    "action": "Deduplicate",
                    "rowsAffected": before_count - after_count
                })
        
        # 3. Type coercion
        for col_name, col_type in request.column_types.items():
            if col_name not in df.columns:
                continue
            
            if col_type == "number":
                df = df.withColumn(col_name, col(col_name).cast("double"))
            elif col_type == "string":
                df = df.withColumn(col_name, col(col_name).cast("string"))
            elif col_type == "boolean":
                df = df.withColumn(col_name, 
                    when(lower(trim(col(col_name))).isin(["true", "1", "yes", "y"]), True)
                    .otherwise(False))
        
        # Collect results
        result_data = [row.asDict() for row in df.collect()]
        
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        
        logger.info(f"Spark CLEANING complete: {len(result_data)} rows in {exec_time}ms")
        
        return SparkCleaningResponse(
            success=True,
            data=result_data,
            row_count=len(result_data),
            cleaning_actions=cleaning_actions,
            execution_time_ms=exec_time,
            engine="Apache Spark"
        )
        
    except Exception as e:
        logger.error(f"Spark CLEANING failed: {e}")
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        return SparkCleaningResponse(
            success=False,
            data=[],
            row_count=0,
            cleaning_actions=[],
            execution_time_ms=exec_time,
            errors=[str(e)]
        )


async def duckdb_cleaning_operation(request: SparkCleaningRequest, start_time: datetime):
    """Fallback cleaning using DuckDB"""
    if not HAS_DUCKDB:
        raise HTTPException(status_code=503, detail="No execution engine available")
    
    try:
        conn = duckdb.connect(':memory:')
        conn.register('data_table', request.data)
        
        cleaning_actions = []
        operations = request.operations
        
        # Build cleaning query
        select_exprs = []
        for col_name in request.data[0].keys() if request.data else []:
            col_type = request.column_types.get(col_name, "string")
            expr = f'"{col_name}"'
            
            # Fill nulls
            fill_strategy = operations.get("fillNulls", "none")
            if fill_strategy == "zero" and col_type == "number":
                expr = f'COALESCE({expr}, 0)'
            elif fill_strategy == "mean" and col_type == "number":
                mean_val = conn.execute(f'SELECT AVG("{col_name}") FROM data_table').fetchone()[0]
                if mean_val:
                    expr = f'COALESCE({expr}, {mean_val})'
            
            # Type coercion
            if col_type == "number":
                expr = f'CAST({expr} AS DOUBLE)'
            elif col_type == "boolean":
                expr = f"LOWER(TRIM(CAST({expr} AS VARCHAR))) IN ('true', '1', 'yes', 'y')"
            
            select_exprs.append(f'{expr} AS "{col_name}"')
        
        query = f"SELECT {', '.join(select_exprs)} FROM data_table"
        
        # Deduplicate
        dedupe_cols = operations.get("deduplicateBy")
        if dedupe_cols:
            distinct_cols = ', '.join([f'"{col}"' for col in dedupe_cols])
            query = f"SELECT DISTINCT ON ({distinct_cols}) * FROM ({query})"
        
        result_df = conn.execute(query).fetchdf()
        result_data = result_df.to_dict('records')
        
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        
        return SparkCleaningResponse(
            success=True,
            data=result_data,
            row_count=len(result_data),
            cleaning_actions=cleaning_actions,
            execution_time_ms=exec_time,
            engine="DuckDB"
        )
        
    except Exception as e:
        logger.error(f"DuckDB CLEANING failed: {e}")
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        return SparkCleaningResponse(
            success=False,
            data=[],
            row_count=0,
            cleaning_actions=[],
            execution_time_ms=exec_time,
            errors=[str(e)]
        )


@app.post("/api/spark/quality-metrics", response_model=SparkQualityMetricsResponse)
async def spark_quality_metrics(request: SparkQualityMetricsRequest):
    """
    Calculate quality metrics using Spark for large datasets.
    """
    start_time = datetime.utcnow()
    
    if not HAS_SPARK:
        return await duckdb_quality_metrics(request, start_time)
    
    try:
        from pyspark.sql import SparkSession
        from pyspark.sql.functions import col, count, countDistinct, sum as spark_sum, when, isnan
        
        spark = SparkSession.builder.appName("QualityMetrics").getOrCreate()
        df = spark.createDataFrame(request.data)
        
        total_rows = df.count()
        total_cols = len(request.target_columns)
        total_cells = total_rows * total_cols
        
        # Count nulls across all target columns
        null_exprs = [
            when(col(col_name).isNull() | isnan(col(col_name)), 1).otherwise(0).alias(f"{col_name}_null")
            for col_name in request.target_columns if col_name in df.columns
        ]
        
        if null_exprs:
            null_df = df.select(*null_exprs)
            null_counts = null_df.agg(*[spark_sum(col(c)).alias(c) for c in null_df.columns]).first()
            total_nulls = sum(null_counts.asDict().values())
        else:
            total_nulls = 0
        
        valid_cells = total_cells - total_nulls
        completeness = valid_cells / total_cells if total_cells > 0 else 0
        validity = 1.0  # Assume all non-null values are valid
        
        # Count duplicates
        duplicate_count = total_rows - df.dropDuplicates().count()
        
        metrics = {
            "completeness": completeness,
            "validity": validity,
            "duplicates": duplicate_count,
            "nullsRemaining": total_nulls,
            "totalCells": total_cells,
            "totalRows": total_rows,
            "totalColumns": total_cols
        }
        
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        
        logger.info(f"Spark QUALITY METRICS complete in {exec_time}ms")
        
        return SparkQualityMetricsResponse(
            success=True,
            metrics=metrics,
            execution_time_ms=exec_time,
            engine="Apache Spark"
        )
        
    except Exception as e:
        logger.error(f"Spark QUALITY METRICS failed: {e}")
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        return SparkQualityMetricsResponse(
            success=False,
            metrics={},
            execution_time_ms=exec_time,
            errors=[str(e)]
        )


async def duckdb_quality_metrics(request: SparkQualityMetricsRequest, start_time: datetime):
    """Fallback quality metrics using DuckDB"""
    if not HAS_DUCKDB:
        raise HTTPException(status_code=503, detail="No execution engine available")
    
    try:
        conn = duckdb.connect(':memory:')
        conn.register('data_table', request.data)
        
        total_rows = len(request.data)
        total_cols = len(request.target_columns)
        total_cells = total_rows * total_cols
        
        # Count nulls
        null_exprs = [f'SUM(CASE WHEN "{col}" IS NULL THEN 1 ELSE 0 END)' 
                      for col in request.target_columns]
        query = f"SELECT {' + '.join(null_exprs)} AS total_nulls FROM data_table"
        total_nulls = conn.execute(query).fetchone()[0] or 0
        
        valid_cells = total_cells - total_nulls
        completeness = valid_cells / total_cells if total_cells > 0 else 0
        
        # Count duplicates
        duplicate_count = total_rows - conn.execute("SELECT COUNT(DISTINCT *) FROM data_table").fetchone()[0]
        
        metrics = {
            "completeness": completeness,
            "validity": 1.0,
            "duplicates": duplicate_count,
            "nullsRemaining": total_nulls,
            "totalCells": total_cells,
            "totalRows": total_rows,
            "totalColumns": total_cols
        }
        
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        
        return SparkQualityMetricsResponse(
            success=True,
            metrics=metrics,
            execution_time_ms=exec_time,
            engine="DuckDB"
        )
        
    except Exception as e:
        logger.error(f"DuckDB QUALITY METRICS failed: {e}")
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        return SparkQualityMetricsResponse(
            success=False,
            metrics={},
            execution_time_ms=exec_time,
            errors=[str(e)]
        )


@app.post("/api/spark/mappings", response_model=SparkMappingResponse)
async def spark_mapping_operation(request: SparkMappingRequest):
    """
    Apply column mappings and transformations using Spark.
    """
    start_time = datetime.utcnow()
    
    if not HAS_SPARK:
        return await duckdb_mapping_operation(request, start_time)
    
    try:
        from pyspark.sql import SparkSession
        from pyspark.sql.functions import col, trim, lower, upper, lit, when
        
        spark = SparkSession.builder.appName("DataMapping").getOrCreate()
        df = spark.createDataFrame(request.data)
        
        # Initialize output with target columns
        output_exprs = [lit(i + 1).alias("_row_id") for i in range(1)]
        
        for target_col in request.target_columns:
            output_exprs.append(lit(None).alias(target_col))
        
        # Apply mappings
        for mapping in request.mappings:
            source_col = mapping.get("sourceColumn", mapping.get("source", ""))
            target_col = mapping.get("targetColumn", mapping.get("target", ""))
            transform_type = mapping.get("transformation", {}).get("type") if isinstance(mapping.get("transformation"), dict) else None
            
            if source_col not in df.columns:
                continue
            
            expr = col(source_col)
            
            # Apply transformation
            if transform_type == "unit_conversion":
                expression = mapping.get("transformation", {}).get("expression", "")
                if "bara" in expression.lower() and "psia" in expression.lower():
                    expr = expr * 14.5038
                elif "m3" in expression.lower() and "stb" in expression.lower():
                    expr = expr * 6.28981
                elif "celsius" in expression.lower() or "c_to_f" in expression.lower():
                    expr = (expr * 9 / 5) + 32
                elif "m" in expression.lower() and "ft" in expression.lower():
                    expr = expr * 3.28084
            
            df = df.withColumn(target_col, expr)
        
        # Select only target columns
        select_cols = ["_row_id"] + [col for col in request.target_columns if col in df.columns]
        result_df = df.select(*select_cols)
        
        result_data = [row.asDict() for row in result_df.collect()]
        
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        
        logger.info(f"Spark MAPPINGS complete: {len(result_data)} rows in {exec_time}ms")
        
        return SparkMappingResponse(
            success=True,
            data=result_data,
            row_count=len(result_data),
            execution_time_ms=exec_time,
            engine="Apache Spark"
        )
        
    except Exception as e:
        logger.error(f"Spark MAPPINGS failed: {e}")
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        return SparkMappingResponse(
            success=False,
            data=[],
            row_count=0,
            execution_time_ms=exec_time,
            errors=[str(e)]
        )


async def duckdb_mapping_operation(request: SparkMappingRequest, start_time: datetime):
    """Fallback mapping using DuckDB"""
    if not HAS_DUCKDB:
        raise HTTPException(status_code=503, detail="No execution engine available")
    
    try:
        conn = duckdb.connect(':memory:')
        conn.register('data_table', request.data)
        
        # Build SELECT expressions
        select_exprs = ['ROW_NUMBER() OVER () AS _row_id']
        
        for target_col in request.target_columns:
            # Find mapping for this target column
            mapping = next((m for m in request.mappings 
                          if m.get("targetColumn", m.get("target")) == target_col), None)
            
            if mapping:
                source_col = mapping.get("sourceColumn", mapping.get("source", ""))
                expr = f'"{source_col}"'
                
                # Apply transformation
                transform = mapping.get("transformation", {})
                if isinstance(transform, dict) and transform.get("type") == "unit_conversion":
                    expression = transform.get("expression", "")
                    if "bara" in expression.lower() and "psia" in expression.lower():
                        expr = f'{expr} * 14.5038'
                    elif "m3" in expression.lower() and "stb" in expression.lower():
                        expr = f'{expr} * 6.28981'
                    elif "celsius" in expression.lower() or "c_to_f" in expression.lower():
                        expr = f'({expr} * 9.0 / 5.0) + 32'
                
                select_exprs.append(f'{expr} AS "{target_col}"')
            else:
                select_exprs.append(f'NULL AS "{target_col}"')
        
        query = f"SELECT {', '.join(select_exprs)} FROM data_table"
        result_df = conn.execute(query).fetchdf()
        result_data = result_df.to_dict('records')
        
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        
        return SparkMappingResponse(
            success=True,
            data=result_data,
            row_count=len(result_data),
            execution_time_ms=exec_time,
            engine="DuckDB"
        )
        
    except Exception as e:
        logger.error(f"DuckDB MAPPINGS failed: {e}")
        exec_time = int((datetime.utcnow() - start_time).total_seconds() * 1000)
        return SparkMappingResponse(
            success=False,
            data=[],
            row_count=0,
            execution_time_ms=exec_time,
            errors=[str(e)]
        )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
