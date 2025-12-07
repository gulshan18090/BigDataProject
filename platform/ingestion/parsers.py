"""
Multi-format file parsers for CSV, JSON, XML, and Parquet files.
Production-ready with proper error handling and logging.
"""
import csv
import json
import logging
from typing import List, Dict, Any, Generator
from abc import ABC, abstractmethod

logger = logging.getLogger(__name__)


class BaseParser(ABC):
    """Abstract base class for all file parsers."""
    
    @abstractmethod
    def parse(self, file_path: str) -> Generator[Dict[str, Any], None, None]:
        """Parse file and yield records one by one."""
        pass
    
    @abstractmethod
    def supports(self, file_path: str) -> bool:
        """Check if this parser supports the given file."""
        pass


class CSVParser(BaseParser):
    """Parser for CSV files."""
    
    def supports(self, file_path: str) -> bool:
        return file_path.lower().endswith('.csv')
    
    def parse(self, file_path: str) -> Generator[Dict[str, Any], None, None]:
        try:
            with open(file_path, mode='r', encoding='utf-8-sig') as csvfile:
                reader = csv.DictReader(csvfile)
                for row in reader:
                    # Clean up keys and values
                    cleaned_row = {k.strip(): v.strip() if isinstance(v, str) else v 
                                   for k, v in row.items()}
                    yield cleaned_row
        except Exception as e:
            logger.error(f"CSV parsing error for {file_path}: {e}")
            raise


class JSONParser(BaseParser):
    """Parser for JSON files (single object or array of objects)."""
    
    def supports(self, file_path: str) -> bool:
        return file_path.lower().endswith('.json')
    
    def parse(self, file_path: str) -> Generator[Dict[str, Any], None, None]:
        try:
            with open(file_path, mode='r', encoding='utf-8') as jsonfile:
                data = json.load(jsonfile)
                
                # Handle both single object and array
                if isinstance(data, list):
                    for record in data:
                        yield record
                elif isinstance(data, dict):
                    # Check if it's a wrapper with a data array
                    if 'data' in data and isinstance(data['data'], list):
                        for record in data['data']:
                            yield record
                    else:
                        yield data
                else:
                    raise ValueError(f"Unexpected JSON structure in {file_path}")
        except Exception as e:
            logger.error(f"JSON parsing error for {file_path}: {e}")
            raise


class XMLParser(BaseParser):
    """Parser for XML files."""
    
    def supports(self, file_path: str) -> bool:
        return file_path.lower().endswith('.xml')
    
    def parse(self, file_path: str) -> Generator[Dict[str, Any], None, None]:
        try:
            import xml.etree.ElementTree as ET
            
            tree = ET.parse(file_path)
            root = tree.getroot()
            
            # Handle common XML structures
            for child in root:
                record = self._element_to_dict(child)
                yield record
        except Exception as e:
            logger.error(f"XML parsing error for {file_path}: {e}")
            raise
    
    def _element_to_dict(self, element) -> Dict[str, Any]:
        """Convert XML element to dictionary."""
        result = {}
        
        # Add attributes
        result.update(element.attrib)
        
        # Add child elements
        for child in element:
            if len(child) == 0:
                result[child.tag] = child.text
            else:
                result[child.tag] = self._element_to_dict(child)
        
        # If no children, use text content
        if len(element) == 0 and element.text:
            if not result:
                return element.text
            result['_text'] = element.text
        
        return result


class ParquetParser(BaseParser):
    """Parser for Parquet files using PyArrow."""
    
    def supports(self, file_path: str) -> bool:
        return file_path.lower().endswith('.parquet')
    
    def parse(self, file_path: str) -> Generator[Dict[str, Any], None, None]:
        try:
            import pyarrow.parquet as pq
            
            table = pq.read_table(file_path)
            
            # Convert to pandas for easy iteration
            df = table.to_pandas()
            
            for _, row in df.iterrows():
                yield row.to_dict()
        except ImportError:
            logger.error("PyArrow not installed. Install with: pip install pyarrow")
            raise
        except Exception as e:
            logger.error(f"Parquet parsing error for {file_path}: {e}")
            raise


class ParserFactory:
    """Factory to get the appropriate parser for a file."""
    
    def __init__(self):
        self._parsers = [
            CSVParser(),
            JSONParser(),
            XMLParser(),
            ParquetParser(),
        ]
    
    def get_parser(self, file_path: str) -> BaseParser:
        """Get the appropriate parser for the given file."""
        for parser in self._parsers:
            if parser.supports(file_path):
                return parser
        raise ValueError(f"No parser available for file: {file_path}")
    
    def supported_extensions(self) -> List[str]:
        """Return list of supported file extensions."""
        return ['.csv', '.json', '.xml', '.parquet']


# Singleton instance
parser_factory = ParserFactory()
