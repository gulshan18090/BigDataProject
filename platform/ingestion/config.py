import os

# Base directory (inside container or local)
BASE_DIR = os.environ.get('APP_BASE_DIR', os.path.dirname(os.path.abspath(__file__)))

# Directories
WATCH_DIR = os.environ.get('WATCH_DIR', os.path.join(BASE_DIR, 'inbox'))
ARCHIVE_DIR = os.environ.get('ARCHIVE_DIR', os.path.join(BASE_DIR, 'archive'))
ERROR_DIR = os.environ.get('ERROR_DIR', os.path.join(BASE_DIR, 'errors'))
LOG_DIR = os.environ.get('LOG_DIR', os.path.join(BASE_DIR, 'logs'))

# Kafka Configuration
KAFKA_SERVERS = os.environ.get('KAFKA_SERVERS', 'kafka:9092').split(',')
KAFKA_TOPIC = os.environ.get('KAFKA_TOPIC', 'raw.well_measurements.v1')

# Schema Registry (optional)
SCHEMA_REGISTRY_URL = os.environ.get('SCHEMA_REGISTRY_URL', 'http://schema-registry:8081')

# Polling interval
SLEEP_INTERVAL = int(os.environ.get('SLEEP_INTERVAL', '2'))

# API Configuration
API_PORT = int(os.environ.get('API_PORT', '8000'))
API_HOST = os.environ.get('API_HOST', '0.0.0.0')

# Logging level
LOG_LEVEL = os.environ.get('LOG_LEVEL', 'INFO')
