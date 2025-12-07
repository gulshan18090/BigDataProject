/**
 * Backend Service - Connect Frontend to Spark/Kafka Platform
 * 
 * This service offloads heavy data processing to the backend:
 * - CSV Processing (type inference, PK detection, stats)
 * - Join Detection (content-based analysis)
 * - Data Transformations (mapping, cleaning)
 * - Analytics (correlations, patterns)
 * 
 * ARCHITECTURE:
 * ┌─────────────┐     ┌─────────────┐     ┌─────────────┐     ┌─────────────┐
 * │   Frontend  │ ──► │  Ingestion  │ ──► │   Kafka     │ ──► │   Spark     │
 * │   (React)   │     │   API:8000  │     │             │     │   + Delta   │
 * └─────────────┘     └─────────────┘     └─────────────┘     └─────────────┘
 *                           │
 *                    ┌──────┴──────┐
 *                    │   DuckDB    │  (for fast analytics)
 *                    └─────────────┘
 * 
 * SIZE-BASED ROUTING:
 * - Small datasets (<5000 rows): Process locally in browser
 * - Large datasets (>=5000 rows): Offload to backend
 */

// Configuration - adjust for your environment
const BACKEND_CONFIG = {
  INGESTION_API: import.meta.env.VITE_INGESTION_API || 'http://localhost:8000',
  USE_BACKEND: import.meta.env.VITE_USE_BACKEND === 'true' || true, // Enable by default
  BATCH_SIZE: 1000, // Send data in batches of 1000 rows
  
  // Size thresholds for backend offloading
  ROW_THRESHOLD: 5000,      // Use backend if >5000 rows
  COLUMN_THRESHOLD: 50,     // Use backend if >50 columns
  CELL_THRESHOLD: 100000,   // Use backend if >100k total cells
};

export interface BackendHealth {
  status: 'healthy' | 'degraded' | 'offline';
  kafka_connected: boolean;
  duckdb_available?: boolean;
  timestamp: string;
}

export interface IngestResponse {
  success: boolean;
  message: string;
  records_processed: number;
  errors: string[];
}

export interface BackendSchema {
  name: string;
  fields: Record<string, any>;
}

// ============================================================================
// DATA PROCESSING TYPES
// ============================================================================

export interface CSVProcessRequest {
  table_id: string;
  table_name: string;
  headers: string[];
  rows: any[][];
}

export interface CSVProcessResponse {
  table_id: string;
  row_count: number;
  columns: {
    id: string;
    name: string;
    type: string;
    tableName: string;
    sampleValues: string[];
    stats: {
      uniqueCount: number;
      nullCount: number;
      totalCount: number;
      completeness: number;
      uniqueRatio: number;
      min?: number;
      max?: number;
      mean?: number;
    };
  }[];
  primary_key: string[];
  sample_entities: string[];
  metadata: {
    processedAt: string;
    processingTimeMs: number;
    usedDuckDB: boolean;
    columnTypes: Record<string, string>;
  };
}

export interface JoinDetectionRequest {
  tables: {
    id: string;
    headers: string[];
    rows: any[][];
  }[];
}

export interface JoinDetectionResponse {
  joins: {
    leftTable: string;
    rightTable: string;
    leftKey: string;
    rightKey: string;
    joinType: string;
    confidence: number;
    reasoning: string;
    method: string;
  }[];
  execution_time_ms: number;
}

export interface TransformRequest {
  data: Record<string, any>[];
  mappings: {
    sourceColumn: string;
    targetColumn: string;
    transformation?: {
      type: string;
      expression?: string;
    };
  }[];
  cleaning_options: {
    fillNulls: 'none' | 'zero' | 'mean' | 'forward';
    deduplicateBy?: string[];
  };
}

export interface TransformResponse {
  data: Record<string, any>[];
  row_count: number;
  cleaning_actions: {
    column: string;
    action: string;
    rowsAffected: number;
  }[];
  execution_time_ms: number;
}

export interface AnalyticsRequest {
  tables: {
    id: string;
    headers: string[];
    rows: any[][];
  }[];
  analysis_type: 'correlations' | 'statistics' | 'patterns';
}

export interface AnalyticsResponse {
  results: Record<string, any>;
  execution_time_ms: number;
}

/**
 * Check if backend is available and healthy
 */
export async function checkBackendHealth(): Promise<BackendHealth> {
  try {
    const response = await fetch(`${BACKEND_CONFIG.INGESTION_API}/health`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
    });
    
    if (response.ok) {
      return await response.json();
    }
    
    return { status: 'offline', kafka_connected: false, timestamp: new Date().toISOString() };
  } catch (error) {
    console.warn('[BackendService] Backend not available:', error);
    return { status: 'offline', kafka_connected: false, timestamp: new Date().toISOString() };
  }
}

// Cache backend availability to avoid repeated checks
let _backendAvailable: boolean | null = null;
let _lastHealthCheck: number = 0;
const HEALTH_CHECK_INTERVAL = 30000; // 30 seconds

/**
 * Check if we should use backend for processing (with caching)
 */
export async function shouldUseBackend(): Promise<boolean> {
  if (!BACKEND_CONFIG.USE_BACKEND) {
    return false;
  }
  
  // Use cached result if recent
  const now = Date.now();
  if (_backendAvailable !== null && now - _lastHealthCheck < HEALTH_CHECK_INTERVAL) {
    return _backendAvailable;
  }
  
  const health = await checkBackendHealth();
  _backendAvailable = health.status === 'healthy' || health.status === 'degraded';
  _lastHealthCheck = now;
  
  return _backendAvailable;
}

/**
 * Check if data size exceeds thresholds for backend processing
 */
export function shouldOffloadToBackend(rowCount: number, columnCount: number): boolean {
  const totalCells = rowCount * columnCount;
  
  return (
    rowCount > BACKEND_CONFIG.ROW_THRESHOLD ||
    columnCount > BACKEND_CONFIG.COLUMN_THRESHOLD ||
    totalCells > BACKEND_CONFIG.CELL_THRESHOLD
  );
}

/**
 * Ingest CSV data to backend via Kafka
 * Automatically batches large datasets
 */
export async function ingestToBackend(
  entityType: string,
  records: Record<string, any>[],
  onProgress?: (processed: number, total: number) => void
): Promise<IngestResponse> {
  const totalRecords = records.length;
  let totalProcessed = 0;
  const allErrors: string[] = [];
  
  console.log(`[BackendService] Ingesting ${totalRecords} ${entityType} records to backend...`);
  
  // Process in batches to avoid overwhelming the API
  for (let i = 0; i < records.length; i += BACKEND_CONFIG.BATCH_SIZE) {
    const batch = records.slice(i, i + BACKEND_CONFIG.BATCH_SIZE);
    
    try {
      const response = await fetch(`${BACKEND_CONFIG.INGESTION_API}/api/ingest/batch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          entity_type: entityType,
          records: batch,
        }),
      });
      
      if (response.ok) {
        const result: IngestResponse = await response.json();
        totalProcessed += result.records_processed;
        allErrors.push(...result.errors);
      } else {
        const errorText = await response.text();
        allErrors.push(`Batch ${i / BACKEND_CONFIG.BATCH_SIZE}: ${errorText}`);
      }
      
      // Report progress
      if (onProgress) {
        onProgress(Math.min(i + BACKEND_CONFIG.BATCH_SIZE, totalRecords), totalRecords);
      }
      
    } catch (error: any) {
      allErrors.push(`Batch ${i / BACKEND_CONFIG.BATCH_SIZE}: ${error.message}`);
    }
  }
  
  return {
    success: allErrors.length === 0,
    message: `Processed ${totalProcessed}/${totalRecords} records`,
    records_processed: totalProcessed,
    errors: allErrors,
  };
}

/**
 * Get available schemas from backend
 */
export async function getBackendSchemas(): Promise<BackendSchema[]> {
  try {
    const response = await fetch(`${BACKEND_CONFIG.INGESTION_API}/api/schemas`);
    
    if (response.ok) {
      const data = await response.json();
      return Object.entries(data.details || {}).map(([name, fields]) => ({
        name,
        fields: fields as Record<string, any>,
      }));
    }
    
    return [];
  } catch (error) {
    console.warn('[BackendService] Failed to get schemas:', error);
    return [];
  }
}

/**
 * Map entity type from table name
 */
export function inferEntityType(tableName: string): string {
  const name = tableName.toLowerCase();
  
  if (name.includes('entity') && (name.includes('measurement') || name.includes('event') || name.includes('data'))) {
    return 'EntityMeasurement';
  }
  if (name.includes('gps') || name.includes('position') || name.includes('location')) {
    return 'GPSPosition';
  }
  if (name.includes('event') || name.includes('log') || name.includes('alert')) {
    return 'OperationalEvent';
  }
  if (name.includes('pressure') && name.includes('test')) {
    return 'PressureTest';
  }
  
  // Default to generic
  return 'GenericRecord';
}

/**
 * Convert CSV rows to backend-compatible records
 */
export function convertToBackendRecords(
  headers: string[],
  rows: any[][],
  entityType: string
): Record<string, any>[] {
  return rows.map(row => {
    const record: Record<string, any> = {};
    
    headers.forEach((header, i) => {
      const value = row[i];
      
      // Convert header names to snake_case
      const key = header.toLowerCase().replace(/[\s\-]+/g, '_');
      
      // Parse values
      if (value === null || value === undefined || value === '') {
        record[key] = null;
      } else if (!isNaN(Number(value)) && value !== '') {
        record[key] = Number(value);
      } else {
        record[key] = String(value);
      }
    });
    
    // Add timestamp if not present
    if (!record.timestamp_utc && !record.event_timestamp_utc) {
      record.timestamp_utc = new Date().toISOString();
    }
    
    return record;
  });
}

/**
 * Backend-accelerated data processing
 * Falls back to frontend processing if backend unavailable
 */
export async function processWithBackend<T>(
  operation: string,
  data: any,
  fallbackFn: () => T | Promise<T>
): Promise<T> {
  const useBackend = await shouldUseBackend();
  
  if (!useBackend) {
    console.log(`[BackendService] Backend not available, using frontend for ${operation}`);
    return fallbackFn();
  }
  
  // For now, most operations still use frontend
  // This is a placeholder for future backend integration
  console.log(`[BackendService] Operation ${operation} would use backend (not implemented yet)`);
  return fallbackFn();
}

// ============================================================================
// CSV PROCESSING - Offload type inference, PK detection, stats
// ============================================================================

/**
 * Process CSV via backend - handles large files without browser memory issues
 */
export async function processCSVViaBackend(
  tableId: string,
  tableName: string,
  headers: string[],
  rows: any[][]
): Promise<CSVProcessResponse | null> {
  const useBackend = await shouldUseBackend();
  
  if (!useBackend) {
    console.log('[BackendService] Backend not available for CSV processing');
    return null;
  }
  
  console.log(`[BackendService] Processing CSV via backend: ${tableName} (${rows.length} rows)`);
  
  try {
    const response = await fetch(`${BACKEND_CONFIG.INGESTION_API}/api/process/csv`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_id: tableId,
        table_name: tableName,
        headers,
        rows
      } as CSVProcessRequest)
    });
    
    if (response.ok) {
      const result = await response.json();
      console.log(`[BackendService] CSV processed in ${result.metadata?.processingTimeMs}ms`);
      return result;
    } else {
      console.error('[BackendService] CSV processing failed:', await response.text());
      return null;
    }
  } catch (error) {
    console.error('[BackendService] CSV processing error:', error);
    return null;
  }
}

// ============================================================================
// JOIN DETECTION - Offload content-based join key detection
// ============================================================================

/**
 * Detect joins via backend - handles O(n²) comparisons efficiently
 */
export async function detectJoinsViaBackend(
  tables: { id: string; headers: string[]; rows: any[][] }[]
): Promise<JoinDetectionResponse | null> {
  const useBackend = await shouldUseBackend();
  
  if (!useBackend) {
    console.log('[BackendService] Backend not available for join detection');
    return null;
  }
  
  console.log(`[BackendService] Detecting joins via backend for ${tables.length} tables`);
  
  try {
    const response = await fetch(`${BACKEND_CONFIG.INGESTION_API}/api/process/joins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tables } as JoinDetectionRequest)
    });
    
    if (response.ok) {
      const result = await response.json();
      console.log(`[BackendService] Join detection: ${result.joins.length} joins in ${result.execution_time_ms}ms`);
      return result;
    } else {
      console.error('[BackendService] Join detection failed:', await response.text());
      return null;
    }
  } catch (error) {
    console.error('[BackendService] Join detection error:', error);
    return null;
  }
}

// ============================================================================
// DATA TRANSFORMATION - Offload mapping and cleaning
// ============================================================================

/**
 * Apply transformations via backend - handles large datasets efficiently
 */
export async function transformViaBackend(
  data: Record<string, any>[],
  mappings: TransformRequest['mappings'],
  cleaningOptions: TransformRequest['cleaning_options']
): Promise<TransformResponse | null> {
  const useBackend = await shouldUseBackend();
  
  if (!useBackend) {
    console.log('[BackendService] Backend not available for transformation');
    return null;
  }
  
  // SAFETY: Limit data size to prevent JSON.stringify crash
  // 100k rows is roughly the safe limit for browser JSON serialization
  const MAX_ROWS = 100000;
  const processData = data.length > MAX_ROWS 
    ? data.slice(0, MAX_ROWS) 
    : data;
  
  if (data.length > MAX_ROWS) {
    console.warn(`[BackendService] Data too large (${data.length} rows), processing first ${MAX_ROWS} rows`);
  }
  
  console.log(`[BackendService] Transforming ${processData.length} rows via backend`);
  
  try {
    const response = await fetch(`${BACKEND_CONFIG.INGESTION_API}/api/process/transform`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: processData,
        mappings,
        cleaning_options: cleaningOptions
      } as TransformRequest)
    });
    
    if (response.ok) {
      const result = await response.json();
      console.log(`[BackendService] Transform complete: ${result.row_count} rows in ${result.execution_time_ms}ms`);
      return result;
    } else {
      console.error('[BackendService] Transform failed:', await response.text());
      return null;
    }
  } catch (error) {
    console.error('[BackendService] Transform error:', error);
    return null;
  }
}

// ============================================================================
// ANALYTICS - Offload heavy computations
// ============================================================================

/**
 * Run analytics via backend - correlations, patterns, statistics
 */
export async function runAnalyticsViaBackend(
  tables: { id: string; headers: string[]; rows: any[][] }[],
  analysisType: 'correlations' | 'statistics' | 'patterns'
): Promise<AnalyticsResponse | null> {
  const useBackend = await shouldUseBackend();
  
  if (!useBackend) {
    console.log('[BackendService] Backend not available for analytics');
    return null;
  }
  
  console.log(`[BackendService] Running ${analysisType} analytics via backend`);
  
  try {
    const response = await fetch(`${BACKEND_CONFIG.INGESTION_API}/api/process/analytics`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tables,
        analysis_type: analysisType
      } as AnalyticsRequest)
    });
    
    if (response.ok) {
      const result = await response.json();
      console.log(`[BackendService] Analytics complete in ${result.execution_time_ms}ms`);
      return result;
    } else {
      console.error('[BackendService] Analytics failed:', await response.text());
      return null;
    }
  } catch (error) {
    console.error('[BackendService] Analytics error:', error);
    return null;
  }
}

// Export config for UI
export const backendConfig = BACKEND_CONFIG;
