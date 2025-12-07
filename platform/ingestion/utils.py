import os
import shutil
import logging
import csv
from datetime import datetime

def setup_logger(log_dir):
    if not os.path.exists(log_dir):
        os.makedirs(log_dir)
    
    logging.basicConfig(
        filename=os.path.join(log_dir, 'ingestion.log'),
        level=logging.INFO,
        format='%(asctime)s - %(levelname)s - %(message)s'
    )
    # Also print to stdout for Docker logs
    console = logging.StreamHandler()
    console.setLevel(logging.INFO)
    logging.getLogger('').addHandler(console)
    return logging.getLogger(__name__)

def safe_move_file(src, dest_folder, logger):
    try:
        if not os.path.exists(dest_folder):
            os.makedirs(dest_folder)
        
        filename = os.path.basename(src)
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        dest_path = os.path.join(dest_folder, f"{timestamp}_{filename}")
        
        shutil.move(src, dest_path)
        logger.info(f"Moved file {src} to {dest_path}")
        return True
    except Exception as e:
        logger.error(f"Failed to move file {src}: {e}")
        return False

def read_csv_rows(file_path, logger):
    rows = []
    try:
        with open(file_path, mode='r', encoding='utf-8-sig') as csvfile:
            reader = csv.DictReader(csvfile)
            for row in reader:
                rows.append(row)
        return rows
    except Exception as e:
        logger.error(f"Failed to read CSV {file_path}: {e}")
        raise e
