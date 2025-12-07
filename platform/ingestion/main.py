"""
Production-ready main ingestion service.
Watches folder for files (CSV/JSON/XML/Parquet), validates, and sends to Kafka.
Also runs FastAPI server for REST ingestion.
"""
import time
import os
import json
import threading
from datetime import datetime
from kafka import KafkaProducer
from kafka.errors import KafkaError

import config
from utils import setup_logger, safe_move_file
from parsers import parser_factory
from validators import schema_validator


def get_topic_for_entity(entity_type: str) -> str:
    """Get Kafka topic name for entity type."""
    topic_map = {
        "WellMeasurement": "raw.well_measurements.v1",
        "GPSPosition": "raw.gps_positions.v1",
        "OperationalEvent": "raw.operational_events.v1",
        "PressureTest": "raw.pressure_tests.v1",
    }
    return topic_map.get(entity_type, f"raw.{entity_type.lower()}.v1")


def run_file_watcher():
    """Main file watcher loop."""
    logger = setup_logger(config.LOG_DIR)
    logger.info("=" * 60)
    logger.info("Starting Production Ingestion Service v2.0")
    logger.info("=" * 60)

    # Ensure directories exist
    for d in [config.WATCH_DIR, config.ARCHIVE_DIR, config.ERROR_DIR, config.LOG_DIR]:
        if not os.path.exists(d):
            os.makedirs(d)
            logger.info(f"Created directory: {d}")

    # Initialize Kafka Producer with retries
    producer = None
    retry_count = 0
    max_retries = 30
    
    while not producer and retry_count < max_retries:
        try:
            producer = KafkaProducer(
                bootstrap_servers=config.KAFKA_SERVERS,
                value_serializer=lambda v: json.dumps(v).encode('utf-8'),
                acks='all',
                retries=3,
            )
            logger.info("Connected to Kafka successfully.")
        except KafkaError as e:
            retry_count += 1
            logger.warning(f"Kafka not ready (attempt {retry_count}/{max_retries}): {e}")
            time.sleep(5)
    
    if not producer:
        logger.error("Failed to connect to Kafka after maximum retries. Exiting.")
        return

    logger.info(f"Watching directory: {config.WATCH_DIR}")
    logger.info(f"Supported formats: {parser_factory.supported_extensions()}")

    processed_files = set()
    stats = {"files_processed": 0, "records_sent": 0, "errors": 0}

    while True:
        try:
            # Get all supported files
            files = [f for f in os.listdir(config.WATCH_DIR) 
                     if any(f.lower().endswith(ext) for ext in parser_factory.supported_extensions())]
            
            for filename in files:
                if filename in processed_files:
                    continue
                    
                file_path = os.path.join(config.WATCH_DIR, filename)
                
                # Skip if file is still being written
                try:
                    size1 = os.path.getsize(file_path)
                    time.sleep(0.5)
                    size2 = os.path.getsize(file_path)
                    if size1 != size2:
                        continue
                except:
                    continue
                
                logger.info(f"Processing file: {filename}")
                process_start = time.time()
                
                try:
                    parser = parser_factory.get_parser(file_path)
                    entity_type = None
                    records_sent = 0
                    validation_errors = []
                    
                    for record in parser.parse(file_path):
                        if entity_type is None:
                            entity_type = schema_validator.detect_entity_type(record, filename)
                            topic = get_topic_for_entity(entity_type)
                            logger.info(f"   Detected: {entity_type} -> {topic}")
                        
                        result = schema_validator.validate(record, entity_type)
                        
                        if not result.is_valid:
                            validation_errors.extend(result.errors)
                            continue
                        
                        record["_source_file"] = filename
                        record["_ingested_at"] = datetime.utcnow().isoformat()
                        record["_source_system"] = "file_ingestion"
                        
                        if result.record:
                            record = result.record
                        
                        producer.send(topic, record)
                        records_sent += 1
                    
                    producer.flush()
                    process_time = time.time() - process_start
                    
                    if validation_errors:
                        logger.warning(f"   {len(validation_errors)} validation errors")
                    
                    logger.info(f"   Sent {records_sent} records in {process_time:.2f}s")
                    safe_move_file(file_path, config.ARCHIVE_DIR, logger)
                    processed_files.add(filename)
                    stats["files_processed"] += 1
                    stats["records_sent"] += records_sent
                    
                except Exception as e:
                    logger.error(f"   Error processing {filename}: {e}")
                    safe_move_file(file_path, config.ERROR_DIR, logger)
                    processed_files.add(filename)
                    stats["errors"] += 1

            time.sleep(config.SLEEP_INTERVAL)
            
        except Exception as e:
            logger.error(f"Unexpected error in main loop: {e}")
            time.sleep(5)


def run_api_server():
    """Run FastAPI server in a separate thread."""
    import uvicorn
    from api import app
    uvicorn.run(app, host="0.0.0.0", port=8000, log_level="info")


def main():
    """Main entry point - runs both file watcher and API server."""
    # Start API server in background thread
    api_thread = threading.Thread(target=run_api_server, daemon=True)
    api_thread.start()
    
    # Run file watcher in main thread
    run_file_watcher()


if __name__ == "__main__":
    main()
