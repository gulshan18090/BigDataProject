"""
Schema validation and data quality checks.
Integrates with Schema Registry and provides local validation.
"""
import json
import logging
from typing import Dict, Any, List, Optional, Tuple
from dataclasses import dataclass
from enum import Enum

logger = logging.getLogger(__name__)


class ValidationLevel(Enum):
    ERROR = "error"
    WARNING = "warning"
    INFO = "info"


@dataclass
class ValidationResult:
    is_valid: bool
    errors: List[str]
    warnings: List[str]
    record: Optional[Dict[str, Any]] = None


class SchemaValidator:
    """Validates records against defined schemas."""
    
    # Define canonical schemas for each entity
    SCHEMAS = {
        "WellMeasurement": {
            "required": ["well_id", "timestamp_utc"],
            "optional": ["measurement_id", "pressure_bar", "pressure_psi", 
                        "temperature_c", "temperature_f", "flow_rate_m3_h",
                        "source_system", "ingest_time"],
            "types": {
                "pressure_bar": (int, float),
                "pressure_psi": (int, float),
                "temperature_c": (int, float),
                "temperature_f": (int, float),
                "flow_rate_m3_h": (int, float),
            },
            "ranges": {
                "pressure_bar": (0, 1000),
                "pressure_psi": (0, 15000),
                "temperature_c": (-50, 500),
                "temperature_f": (-60, 900),
            }
        },
        "GPSPosition": {
            "required": ["asset_id", "timestamp_utc", "latitude", "longitude"],
            "optional": ["position_id", "speed_kmh", "accuracy_m", "source_system"],
            "types": {
                "latitude": (int, float),
                "longitude": (int, float),
                "speed_kmh": (int, float),
                "accuracy_m": (int, float),
            },
            "ranges": {
                "latitude": (-90, 90),
                "longitude": (-180, 180),
                "speed_kmh": (0, 500),
            }
        },
        "OperationalEvent": {
            "required": ["entity_id", "event_type", "event_timestamp_utc"],
            "optional": ["event_id", "entity_type", "payload", "source_system"],
            "types": {},
            "ranges": {}
        },
        "PressureTest": {
            "required": ["test_id", "well_id", "test_date"],
            "optional": ["initial_pressure", "final_pressure", "duration_hours", 
                        "result", "operator", "notes"],
            "types": {
                "initial_pressure": (int, float),
                "final_pressure": (int, float),
                "duration_hours": (int, float),
            },
            "ranges": {
                "initial_pressure": (0, 20000),
                "final_pressure": (0, 20000),
                "duration_hours": (0, 1000),
            }
        }
    }
    
    def __init__(self, schema_registry_url: Optional[str] = None):
        self.schema_registry_url = schema_registry_url
        self._cached_schemas = {}
    
    def validate(self, record: Dict[str, Any], entity_type: str) -> ValidationResult:
        """Validate a record against its schema."""
        errors = []
        warnings = []
        
        schema = self.SCHEMAS.get(entity_type)
        if not schema:
            # Unknown entity type - allow with warning
            warnings.append(f"Unknown entity type: {entity_type}. Skipping schema validation.")
            return ValidationResult(is_valid=True, errors=errors, warnings=warnings, record=record)
        
        # Check required fields
        for field in schema["required"]:
            if field not in record or record[field] is None or record[field] == "":
                errors.append(f"Missing required field: {field}")
        
        # Type validation
        for field, expected_types in schema.get("types", {}).items():
            if field in record and record[field] is not None:
                value = record[field]
                # Try to convert string to number
                if isinstance(value, str):
                    try:
                        value = float(value)
                        record[field] = value
                    except ValueError:
                        errors.append(f"Field {field} should be numeric, got: {value}")
                        continue
                
                if not isinstance(value, expected_types):
                    errors.append(f"Field {field} has wrong type. Expected {expected_types}, got {type(value)}")
        
        # Range validation
        for field, (min_val, max_val) in schema.get("ranges", {}).items():
            if field in record and record[field] is not None:
                value = record[field]
                if isinstance(value, (int, float)):
                    if value < min_val or value > max_val:
                        warnings.append(f"Field {field} value {value} outside expected range [{min_val}, {max_val}]")
        
        return ValidationResult(
            is_valid=len(errors) == 0,
            errors=errors,
            warnings=warnings,
            record=record
        )
    
    def detect_entity_type(self, record: Dict[str, Any], filename: str) -> str:
        """Detect entity type from record fields or filename."""
        fields = set(record.keys())
        
        # Check filename hints
        filename_lower = filename.lower()
        if 'well' in filename_lower or 'measurement' in filename_lower:
            return "WellMeasurement"
        if 'gps' in filename_lower or 'position' in filename_lower:
            return "GPSPosition"
        if 'event' in filename_lower or 'operational' in filename_lower:
            return "OperationalEvent"
        if 'pressure' in filename_lower and 'test' in filename_lower:
            return "PressureTest"
        
        # Check field signatures
        if 'well_id' in fields and ('pressure' in str(fields).lower() or 'temperature' in str(fields).lower()):
            return "WellMeasurement"
        if 'latitude' in fields and 'longitude' in fields:
            return "GPSPosition"
        if 'event_type' in fields:
            return "OperationalEvent"
        
        # Default
        return "WellMeasurement"


class DataQualityChecker:
    """Performs data quality checks on records."""
    
    @staticmethod
    def check_nulls(record: Dict[str, Any], critical_fields: List[str]) -> Tuple[bool, List[str]]:
        """Check for null values in critical fields."""
        issues = []
        for field in critical_fields:
            if field not in record or record[field] is None or record[field] == "":
                issues.append(f"Null or missing value in critical field: {field}")
        return len(issues) == 0, issues
    
    @staticmethod
    def check_duplicates(records: List[Dict[str, Any]], key_fields: List[str]) -> Tuple[List[Dict], List[Dict]]:
        """Separate unique and duplicate records based on key fields."""
        seen = set()
        unique = []
        duplicates = []
        
        for record in records:
            key = tuple(record.get(f) for f in key_fields)
            if key in seen:
                duplicates.append(record)
            else:
                seen.add(key)
                unique.append(record)
        
        return unique, duplicates


# Singleton instances
schema_validator = SchemaValidator()
dq_checker = DataQualityChecker()
