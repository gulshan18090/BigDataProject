/**
 * Spark SQL Service
 * 
 * Provides Spark SQL execution for large-scale data processing.
 * Uses backend API to communicate with Spark cluster.
 * 
 * Architecture Decision (Solution Architect Recommendation):
 * - Use DuckDB for datasets < 500K rows (fast, in-browser)
 * - Use Spark SQL for datasets > 500K rows (scalable, cluster)
 * - Auto-select based on estimated row count
 */

import { TableDef } from '../types';

// Backend URL configuration
const BACKEND_URL = import.meta.env.VITE_INGESTION_API || 'http://localhost:8000';

// ============================================================================
// TYPES
// ============================================================================

export type SqlEngine = 'DUCKDB' | 'SPARK' | 'AUTO';

export interface SparkQueryRequest {
  query: string;
  tables: SparkTableDef[];
  options?: SparkQueryOptions;
}

export interface SparkTableDef {
  name: string;
  headers: string[];
  rows: any[][];
  format?: 'csv' | 'parquet' | 'delta';
}

export interface SparkQueryOptions {
  timeout?: number;        // Max execution time in ms
  limit?: number;          // Max rows to return
  cache?: boolean;         // Cache results in Spark
  explain?: boolean;       // Include execution plan
  partitions?: number;     // Number of partitions
}

export interface SparkQueryResult {
  data: Record<string, any>[];
  columns: string[];
  rowCount: number;
  executionTimeMs: number;
  engine: SqlEngine;
  sparkJobId?: string;
  executionPlan?: string;
  warnings?: string[];
  metadata: {
    sparkVersion?: string;
    executor?: string;
    partitionsUsed?: number;
    bytesScanned?: number;
  };
}

export interface EngineRecommendation {
  recommended: SqlEngine;
  reason: string;
  estimatedRows: number;
  sparkAvailable: boolean;
  duckdbAvailable: boolean;
}

// ============================================================================
// CONSTANTS
// ============================================================================

// Threshold for auto-switching to Spark (500K rows)
const SPARK_THRESHOLD_ROWS = 500_000;

// Spark SQL specific functions that differ from DuckDB
const SPARK_FUNCTIONS: Record<string, string> = {
  // String functions
  'SUBSTR': 'SUBSTRING',
  'LENGTH': 'LENGTH',
  'TRIM': 'TRIM',
  'UPPER': 'UPPER',
  'LOWER': 'LOWER',
  'CONCAT': 'CONCAT',
  
  // Date functions (Spark-specific)
  'CURRENT_DATE': 'CURRENT_DATE()',
  'CURRENT_TIMESTAMP': 'CURRENT_TIMESTAMP()',
  'DATE_ADD': 'DATE_ADD',
  'DATE_SUB': 'DATE_SUB',
  'DATEDIFF': 'DATEDIFF',
  'MONTHS_BETWEEN': 'MONTHS_BETWEEN',
  
  // Aggregate functions
  'COUNT': 'COUNT',
  'SUM': 'SUM',
  'AVG': 'AVG',
  'MIN': 'MIN',
  'MAX': 'MAX',
  'STDDEV': 'STDDEV',
  'VARIANCE': 'VARIANCE',
  
  // Spark-specific functions
  'COLLECT_LIST': 'COLLECT_LIST',
  'COLLECT_SET': 'COLLECT_SET',
  'EXPLODE': 'EXPLODE',
  'POSEXPLODE': 'POSEXPLODE',
  'LATERAL VIEW': 'LATERAL VIEW',
  
  // Window functions
  'ROW_NUMBER': 'ROW_NUMBER',
  'RANK': 'RANK',
  'DENSE_RANK': 'DENSE_RANK',
  'LAG': 'LAG',
  'LEAD': 'LEAD',
  'FIRST': 'FIRST',
  'LAST': 'LAST',
};

// DuckDB-specific functions to translate for Spark
const DUCKDB_TO_SPARK: Record<string, string> = {
  'LIST_AGG': 'COLLECT_LIST',
  'STRING_AGG': 'CONCAT_WS',
  'EPOCH': 'UNIX_TIMESTAMP',
  'STRFTIME': 'DATE_FORMAT',
  'STRPTIME': 'TO_TIMESTAMP',
};

// ============================================================================
// SERVICE CLASS
// ============================================================================

class SparkSqlService {
  private sparkAvailable: boolean = false;
  private sparkVersion: string = '';
  private lastHealthCheck: number = 0;
  private healthCheckInterval: number = 60000; // 1 minute

  /**
   * Check if Spark cluster is available
   */
  async checkSparkAvailability(): Promise<boolean> {
    const now = Date.now();
    
    // Use cached result if recent
    if (now - this.lastHealthCheck < this.healthCheckInterval) {
      return this.sparkAvailable;
    }

    try {
      const response = await fetch(`${BACKEND_URL}/api/spark/health`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });

      if (response.ok) {
        const data = await response.json();
        this.sparkAvailable = data.available === true;
        this.sparkVersion = data.version || '';
        this.lastHealthCheck = now;
        return this.sparkAvailable;
      }
    } catch (error) {
      console.warn('Spark health check failed:', error);
      this.sparkAvailable = false;
    }

    this.lastHealthCheck = now;
    return false;
  }

  /**
   * Get engine recommendation based on data size
   */
  async recommendEngine(tables: TableDef[]): Promise<EngineRecommendation> {
    // Estimate total rows from rowCount property or file if available
    const totalRows = tables.reduce((sum, t) => sum + (t.rowCount || 0), 0);
    const sparkAvailable = await this.checkSparkAvailability();

    let recommended: SqlEngine = 'DUCKDB';
    let reason = '';

    if (totalRows > SPARK_THRESHOLD_ROWS && sparkAvailable) {
      recommended = 'SPARK';
      reason = `Large dataset (${this.formatNumber(totalRows)} rows) - Spark recommended for better performance`;
    } else if (totalRows > SPARK_THRESHOLD_ROWS && !sparkAvailable) {
      recommended = 'DUCKDB';
      reason = `Large dataset but Spark unavailable - Using DuckDB (may be slow)`;
    } else if (totalRows < 100_000) {
      recommended = 'DUCKDB';
      reason = `Small dataset (${this.formatNumber(totalRows)} rows) - DuckDB is faster for this size`;
    } else {
      recommended = 'DUCKDB';
      reason = `Medium dataset (${this.formatNumber(totalRows)} rows) - DuckDB handles this well`;
    }

    return {
      recommended,
      reason,
      estimatedRows: totalRows,
      sparkAvailable,
      duckdbAvailable: true, // DuckDB is always available (WASM)
    };
  }

  /**
   * Execute query using Spark SQL
   */
  async executeSparkQuery(
    query: string,
    tables: TableDef[],
    options: SparkQueryOptions = {}
  ): Promise<SparkQueryResult> {
    const startTime = performance.now();

    // Prepare tables for Spark - we need to read from files
    // Since TableDef has file reference, we'll send table metadata to backend
    const sparkTables: SparkTableDef[] = await Promise.all(tables.map(async t => {
      let headers: string[] = t.columns.map(c => c.name);
      let rows: any[][] = [];
      
      // Try to read from file if available
      if (t.file) {
        try {
          const text = await t.file.text();
          const lines = text.split('\n').filter(l => l.trim());
          if (lines.length > 0) {
            headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
            rows = lines.slice(1).map(line => {
              // Simple CSV parsing (handles basic cases)
              return line.split(',').map(v => v.trim().replace(/^"|"$/g, ''));
            });
          }
        } catch (e) {
          console.warn(`Could not read file for table ${t.name}:`, e);
        }
      }
      
      return {
        name: t.name,
        headers,
        rows,
      };
    }));

    try {
      const response = await fetch(`${BACKEND_URL}/api/spark/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          tables: sparkTables,
          options: {
            timeout: options.timeout || 60000,
            limit: options.limit || 10000,
            cache: options.cache ?? true,
            explain: options.explain ?? false,
          },
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.detail || 'Spark query failed');
      }

      const result = await response.json();
      const executionTime = performance.now() - startTime;

      return {
        data: result.data || [],
        columns: result.columns || [],
        rowCount: result.row_count || 0,
        executionTimeMs: result.execution_time_ms || executionTime,
        engine: 'SPARK',
        sparkJobId: result.job_id,
        executionPlan: result.execution_plan,
        warnings: result.warnings || [],
        metadata: {
          sparkVersion: result.spark_version,
          executor: result.executor,
          partitionsUsed: result.partitions_used,
          bytesScanned: result.bytes_scanned,
        },
      };
    } catch (error: any) {
      throw new Error(`Spark SQL Error: ${error.message}`);
    }
  }

  /**
   * Translate DuckDB SQL to Spark SQL dialect
   */
  translateToSparkSql(duckdbSql: string): string {
    let sparkSql = duckdbSql;

    // Translate DuckDB-specific functions to Spark equivalents
    for (const [duckFunc, sparkFunc] of Object.entries(DUCKDB_TO_SPARK)) {
      const regex = new RegExp(`\\b${duckFunc}\\s*\\(`, 'gi');
      sparkSql = sparkSql.replace(regex, `${sparkFunc}(`);
    }

    // Handle double-quoted identifiers (Spark prefers backticks)
    // But keep double quotes for strings
    sparkSql = this.convertIdentifierQuotes(sparkSql);

    // Handle LIMIT with OFFSET (Spark uses different syntax)
    sparkSql = sparkSql.replace(
      /LIMIT\s+(\d+)\s+OFFSET\s+(\d+)/gi,
      'LIMIT $1 OFFSET $2' // Spark 3.x supports this
    );

    // Handle boolean literals
    sparkSql = sparkSql.replace(/\bTRUE\b/gi, 'true');
    sparkSql = sparkSql.replace(/\bFALSE\b/gi, 'false');

    return sparkSql;
  }

  /**
   * Convert DuckDB double-quoted identifiers to Spark backticks
   */
  private convertIdentifierQuotes(sql: string): string {
    // This is a simplified approach - in practice, you'd want a proper SQL parser
    // We assume double quotes are for identifiers (column/table names)
    const result: string[] = [];
    let inString = false;
    let stringChar = '';
    let i = 0;

    while (i < sql.length) {
      const char = sql[i];

      if (!inString && (char === "'" || char === '"')) {
        // Starting a string or identifier
        if (char === "'" || (char === '"' && this.looksLikeString(sql, i))) {
          inString = true;
          stringChar = char;
          result.push(char);
        } else {
          // It's an identifier - convert to backtick
          const closeQuote = sql.indexOf('"', i + 1);
          if (closeQuote !== -1) {
            const identifier = sql.substring(i + 1, closeQuote);
            result.push('`' + identifier + '`');
            i = closeQuote;
          } else {
            result.push(char);
          }
        }
      } else if (inString && char === stringChar) {
        // Ending a string
        inString = false;
        result.push(char);
      } else {
        result.push(char);
      }

      i++;
    }

    return result.join('');
  }

  /**
   * Heuristic to check if a double quote is starting a string literal
   */
  private looksLikeString(sql: string, pos: number): boolean {
    // If preceded by = or (, it's likely a string value
    const prevChars = sql.substring(Math.max(0, pos - 5), pos).trim();
    return prevChars.endsWith('=') || prevChars.endsWith(',') || prevChars.endsWith('(');
  }

  /**
   * Validate SQL syntax before execution
   */
  validateSql(sql: string): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    // Check for common issues
    if (!sql.trim()) {
      errors.push('Query is empty');
      return { valid: false, errors };
    }

    // Check balanced parentheses
    let parenCount = 0;
    for (const char of sql) {
      if (char === '(') parenCount++;
      if (char === ')') parenCount--;
      if (parenCount < 0) {
        errors.push('Unbalanced parentheses');
        break;
      }
    }
    if (parenCount !== 0 && errors.length === 0) {
      errors.push('Unbalanced parentheses');
    }

    // Check for dangerous operations (optional safety check)
    const dangerous = ['DROP', 'DELETE', 'TRUNCATE', 'ALTER', 'CREATE'];
    for (const cmd of dangerous) {
      if (new RegExp(`^\\s*${cmd}\\b`, 'i').test(sql)) {
        errors.push(`${cmd} operations are not allowed`);
      }
    }

    return { valid: errors.length === 0, errors };
  }

  /**
   * Get SQL dialect hints for the user
   */
  getDialectHints(engine: SqlEngine): string[] {
    if (engine === 'SPARK') {
      return [
        '💡 Use COLLECT_LIST() instead of array aggregation',
        '💡 Use DATE_FORMAT() for date formatting',
        '💡 Window functions: ROW_NUMBER(), LAG(), LEAD() work great',
        '💡 LATERAL VIEW EXPLODE() for unnesting arrays',
        '💡 Use REPARTITION(n) hint for better parallelism',
      ];
    } else {
      return [
        '💡 Use LIST() for array aggregation',
        '💡 Use STRFTIME() for date formatting',
        '💡 DuckDB supports advanced analytical functions',
        '💡 UNNEST() for array expansion',
        '💡 Fast columnar execution - great for analytics',
      ];
    }
  }

  /**
   * Format number with commas
   */
  private formatNumber(n: number): string {
    return n.toLocaleString();
  }

  /**
   * Get estimated query complexity
   */
  estimateComplexity(sql: string): 'low' | 'medium' | 'high' {
    const upperSql = sql.toUpperCase();
    let score = 0;

    // JOINs add complexity
    score += (upperSql.match(/\bJOIN\b/g) || []).length * 2;

    // Subqueries
    score += (upperSql.match(/\(\s*SELECT\b/g) || []).length * 3;

    // Window functions
    score += (upperSql.match(/\bOVER\s*\(/g) || []).length * 2;

    // GROUP BY with many columns
    const groupByMatch = upperSql.match(/GROUP BY\s+(.+?)(?:ORDER|HAVING|LIMIT|$)/i);
    if (groupByMatch) {
      score += (groupByMatch[1].split(',').length - 1);
    }

    // DISTINCT
    if (upperSql.includes('DISTINCT')) score += 1;

    // ORDER BY on large results
    if (upperSql.includes('ORDER BY') && !upperSql.includes('LIMIT')) score += 1;

    if (score <= 2) return 'low';
    if (score <= 5) return 'medium';
    return 'high';
  }
}

// Export singleton instance
export const sparkSqlService = new SparkSqlService();

// Export utility functions
export const checkSparkAvailability = () => sparkSqlService.checkSparkAvailability();
export const recommendEngine = (tables: TableDef[]) => sparkSqlService.recommendEngine(tables);
export const executeSparkQuery = (query: string, tables: TableDef[], options?: SparkQueryOptions) =>
  sparkSqlService.executeSparkQuery(query, tables, options);
export const translateToSparkSql = (duckdbSql: string) => sparkSqlService.translateToSparkSql(duckdbSql);
export const validateSql = (sql: string) => sparkSqlService.validateSql(sql);
export const getDialectHints = (engine: SqlEngine) => sparkSqlService.getDialectHints(engine);
export const estimateComplexity = (sql: string) => sparkSqlService.estimateComplexity(sql);
