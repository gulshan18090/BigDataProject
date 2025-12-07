/**
 * Autonomous Pipeline Engine
 * 
 * ONE-CLICK pipeline generation and execution:
 * 1. Analyze all input files (metadata, statistics, patterns)
 * 2. Auto-detect join keys between tables (MULTI-METHOD with WEIGHTED VOTING)
 * 3. Auto-map columns to target schema
 * 4. Execute full data merge
 * 5. Apply cleaning/transformations
 * 6. Generate decision report
 * 7. Output unified table
 * 
 * BACKEND OFFLOADING:
 * - Large datasets (>5000 rows) are processed via Spark/DuckDB backend
 * - Small datasets processed locally for speed
 */

import { TableDef, ColumnDef, Mapping, DataType, Transformation } from '../types';
import { metadataService, TableMetadata, ColumnMetadata } from './metadataService';
import { schemaRegistry } from './schemaRegistry';
import { 
  shouldUseBackend, 
  shouldOffloadToBackend,
  detectJoinsViaBackend,
  transformViaBackend,
  JoinDetectionResponse,
  TransformResponse,
  performSparkJoin,
  performSparkCleaning,
  calculateSparkQualityMetrics,
  performSparkMappings,
  SparkJoinRequest,
  SparkCleaningRequest,
  SparkQualityMetricsRequest,
  SparkMappingRequest
} from './backendService';
import canonicalSchemasData from '../schemas/canonicalSchemas.json';

// Size thresholds for backend offloading
const BACKEND_THRESHOLDS = {
  ROW_THRESHOLD: 5000,
  TOTAL_ROWS_THRESHOLD: 10000, // Combined rows from all tables
};

// ============================================================================
// JOIN KEY DETECTION METHODS (Multi-Method Approach like MappingCanvas)
// ============================================================================

/**
 * Join Key Detection using multiple strategies with weighted voting
 * Similar to VALENTINA, COMA, DUMAS, EMBDI approach for column mapping
 */
interface JoinKeyCandidate {
  leftColumn: string;
  rightColumn: string;
  method: 'PATTERN' | 'ALIAS' | 'CONTENT' | 'STATISTICS' | 'CARDINALITY' | 'LLM_HINT';
  score: number;
  reasoning: string;
}

interface JoinKeyVotingResult {
  leftColumn: string;
  rightColumn: string;
  finalScore: number;
  votes: Record<string, number>;
  consensus: number; // How many methods agreed
  reasoning: string[];
}

// Method weights for join key detection
// CONSERVATIVE WEIGHTS - prioritize exact matches over statistical hints
const JOIN_KEY_WEIGHTS = {
  ALIAS: 0.35,       // Schema registry alias matching - STRONGEST (exact canonical match)
  CONTENT: 0.30,     // Content overlap (like DUMAS) - STRONG (actual value match)
  PATTERN: 0.20,     // Domain pattern matching - MEDIUM (name-based)
  CARDINALITY: 0.10, // Cardinality matching - WEAK (FK detection)
  STATISTICS: 0.03,  // Statistical distribution - VERY WEAK (can be coincidental)
  LLM_HINT: 0.02     // Semantic hints - VERY WEAK (too broad)
};

// Methods that provide strong evidence (for consensus bonus)
const STRONG_METHODS = new Set(['ALIAS', 'CONTENT']);

/**
 * Normalize string for comparison
 */
const normalizeJoinStr = (str: string): string => {
  return str
    .toLowerCase()
    .replace(/[_\-\s]+/g, '')
    .replace(/dim|fact|tbl/gi, '')
    .trim();
};

/**
 * Calculate Levenshtein similarity for fuzzy matching
 */
const levenshteinSimilarityJoin = (a: string, b: string): number => {
  const na = normalizeJoinStr(a);
  const nb = normalizeJoinStr(b);
  if (na.length === 0 && nb.length === 0) return 1.0;
  if (na.length === 0 || nb.length === 0) return 0.0;
  
  const matrix: number[][] = Array(nb.length + 1).fill(null).map(() => Array(na.length + 1).fill(null));
  for (let i = 0; i <= nb.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= na.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= nb.length; i++) {
    for (let j = 1; j <= na.length; j++) {
      const indicator = nb[i - 1] === na[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + indicator
      );
    }
  }
  return 1.0 - (matrix[nb.length][na.length] / Math.max(na.length, nb.length));
};

/**
 * Method 1: PATTERN - Domain-specific key patterns (like VALENTINA heuristics)
 */
const detectByPattern = (
  col1: ColumnDef, 
  col2: ColumnDef,
  keyPatterns: { keywords: string[], priority: number, weight: number }[]
): JoinKeyCandidate | null => {
  const name1 = col1.name.toLowerCase();
  const name2 = col2.name.toLowerCase();
  
  for (const pattern of keyPatterns) {
    const match1 = pattern.keywords.some(kw => name1.includes(kw));
    const match2 = pattern.keywords.some(kw => name2.includes(kw));
    
    if (match1 && match2) {
      // Both columns match the same key pattern
      const nameSimilarity = levenshteinSimilarityJoin(col1.name, col2.name);
      const score = (pattern.weight * 0.6) + (nameSimilarity * 0.4);
      
      return {
        leftColumn: col1.name,
        rightColumn: col2.name,
        method: 'PATTERN',
        score: score,
        reasoning: `Pattern match: ${pattern.keywords[0]} (name similarity: ${Math.round(nameSimilarity * 100)}%)`
      };
    }
  }
  return null;
};

/**
 * Method 2: ALIAS - Schema Registry alias matching
 */
const detectByAlias = (col1: ColumnDef, col2: ColumnDef): JoinKeyCandidate | null => {
  // Check if both columns map to the same canonical column via aliases
  const matches1 = schemaRegistry.lookupByAlias(col1.name);
  const matches2 = schemaRegistry.lookupByAlias(col2.name);
  
  if (matches1.length > 0 && matches2.length > 0) {
    // Check if they both map to the same column
    for (const m1 of matches1) {
      for (const m2 of matches2) {
        if (m1.columnName === m2.columnName) {
          return {
            leftColumn: col1.name,
            rightColumn: col2.name,
            method: 'ALIAS',
            score: 0.95,
            reasoning: `Both map to canonical column: ${m1.columnName}`
          };
        }
      }
    }
  }
  
  // Fallback: Check if names are similar via aliases
  const name1Norm = normalizeJoinStr(col1.name);
  const name2Norm = normalizeJoinStr(col2.name);
  
  if (name1Norm === name2Norm) {
    return {
      leftColumn: col1.name,
      rightColumn: col2.name,
      method: 'ALIAS',
      score: 0.90,
      reasoning: `Exact normalized match: ${name1Norm}`
    };
  }
  
  return null;
};

/**
 * Method 3: CONTENT - Value overlap analysis (like DUMAS instance-based)
 * OPTIMIZED: Uses sampling for large datasets
 */
const contentValueCache = new Map<string, Set<string>>();

const getContentValues = (col: ColumnDef, data: Record<string, any>[], cacheKey: string): Set<string> => {
  if (contentValueCache.has(cacheKey)) {
    return contentValueCache.get(cacheKey)!;
  }
  // OPTIMIZATION: Sample for large datasets
  const sampleData = data.length > 500 ? data.slice(0, 500) : data;
  const vals = new Set(
    sampleData.map(r => String(r[col.name] || '').toLowerCase().trim()).filter(Boolean)
  );
  contentValueCache.set(cacheKey, vals);
  return vals;
};

const detectByContent = (
  col1: ColumnDef, 
  col2: ColumnDef,
  data1: Record<string, any>[],
  data2: Record<string, any>[],
  tableKey1?: string,
  tableKey2?: string
): JoinKeyCandidate | null => {
  // Get distinct values from actual data (cached)
  const vals1 = getContentValues(col1, data1, `${tableKey1 || 'src'}_${col1.name}`);
  const vals2 = getContentValues(col2, data2, `${tableKey2 || 'tgt'}_${col2.name}`);
  
  if (vals1.size === 0 || vals2.size === 0) return null;
  
  // Calculate Jaccard overlap
  let intersection = 0;
  vals1.forEach(v => { if (vals2.has(v)) intersection++; });
  const union = new Set([...vals1, ...vals2]).size;
  const jaccardScore = union > 0 ? intersection / union : 0;
  
  // Calculate overlap ratio (more lenient for FK relationships)
  const overlapRatio = intersection / Math.min(vals1.size, vals2.size);
  
  // Combine scores
  const score = (jaccardScore * 0.4) + (overlapRatio * 0.6);
  
  // STRICTER: Require at least 50% overlap to be considered a real join key
  if (score > 0.5 && overlapRatio > 0.4) {
    return {
      leftColumn: col1.name,
      rightColumn: col2.name,
      method: 'CONTENT',
      score: score,
      reasoning: `Content overlap: ${Math.round(overlapRatio * 100)}% (${intersection}/${Math.min(vals1.size, vals2.size)} values)`
    };
  }
  
  return null;
};

/**
 * Method 4: STATISTICS - Statistical distribution matching (like EMBDI vectors)
 */
const detectByStatistics = (
  col1: ColumnDef,
  col2: ColumnDef,
  meta1: ColumnMetadata | undefined,
  meta2: ColumnMetadata | undefined
): JoinKeyCandidate | null => {
  if (!meta1 || !meta2) return null;
  
  // Compare cardinality (unique counts)
  const unique1 = meta1.categorical?.uniqueCount || 0;
  const unique2 = meta2.categorical?.uniqueCount || 0;
  
  if (unique1 === 0 || unique2 === 0) return null;
  
  // Keys typically have similar cardinality
  const cardinalityRatio = Math.min(unique1, unique2) / Math.max(unique1, unique2);
  
  // Compare completeness
  const completeness1 = meta1.quality.completeness;
  const completeness2 = meta2.quality.completeness;
  const completenessMatch = 1 - Math.abs(completeness1 - completeness2);
  
  // Compare unique ratio (how "key-like" the column is)
  const uniqueRatio1 = meta1.categorical?.uniqueRatio || 0;
  const uniqueRatio2 = meta2.categorical?.uniqueRatio || 0;
  const uniqueRatioMatch = 1 - Math.abs(uniqueRatio1 - uniqueRatio2);
  
  // Combine scores
  const score = (cardinalityRatio * 0.5) + (completenessMatch * 0.25) + (uniqueRatioMatch * 0.25);
  
  // STRICTER: Only report if VERY similar statistics (likely same underlying data)
  if (score > 0.8 && cardinalityRatio > 0.7 && uniqueRatioMatch > 0.8) {
    return {
      leftColumn: col1.name,
      rightColumn: col2.name,
      method: 'STATISTICS',
      score: score * 0.7, // Discount score - statistics alone isn't strong evidence
      reasoning: `Statistical match: cardinality ${Math.round(cardinalityRatio * 100)}%, ` +
                 `unique ratio ${uniqueRatio1.toFixed(2)} vs ${uniqueRatio2.toFixed(2)}`
    };
  }
  
  return null;
};

/**
 * Method 5: CARDINALITY - Check if one column has subset values of another (FK relationship)
 * OPTIMIZED: Uses cached values and sampling
 */
const detectByCardinality = (
  col1: ColumnDef,
  col2: ColumnDef,
  data1: Record<string, any>[],
  data2: Record<string, any>[],
  tableKey1?: string,
  tableKey2?: string
): JoinKeyCandidate | null => {
  // Reuse cached values from content check
  const vals1 = getContentValues(col1, data1, `${tableKey1 || 'src'}_${col1.name}`);
  const vals2 = getContentValues(col2, data2, `${tableKey2 || 'tgt'}_${col2.name}`);
  
  if (vals1.size === 0 || vals2.size === 0) return null;
  
  // Check if one is subset of other (typical FK relationship)
  let subsetScore = 0;
  let intersection = 0;
  vals1.forEach(v => { if (vals2.has(v)) intersection++; });
  
  const subset1of2 = intersection / vals1.size; // How much of col1 is in col2
  const subset2of1 = intersection / vals2.size; // How much of col2 is in col1
  
  // One being a high subset of other indicates FK relationship
  subsetScore = Math.max(subset1of2, subset2of1);
  
  // STRICTER: Require 85%+ subset match AND check column names look like keys
  const looksLikeKey1 = /(_?id|_?key|_?code|_?no|_?num)$/i.test(col1.name) || /^(id|key|code)$/i.test(col1.name);
  const looksLikeKey2 = /(_?id|_?key|_?code|_?no|_?num)$/i.test(col2.name) || /^(id|key|code)$/i.test(col2.name);
  
  if (subsetScore > 0.85 && (looksLikeKey1 || looksLikeKey2)) {
    return {
      leftColumn: col1.name,
      rightColumn: col2.name,
      method: 'CARDINALITY',
      score: subsetScore * 0.85,
      reasoning: `FK relationship: ${Math.round(subsetScore * 100)}% subset match`
    };
  }
  
  return null;
};

/**
 * Method 6: LLM_HINT - Semantic hints from column names (lightweight, no API call)
 */
const detectBySemanticHint = (col1: ColumnDef, col2: ColumnDef): JoinKeyCandidate | null => {
  // Common semantic mappings for join keys
  const semanticGroups: Record<string, string[]> = {
    'entity_identifier': ['entity', 'entity_id', 'entity_code', 'id', 'code', 'identifier'],
    'date_time': ['date', 'time', 'datetime', 'timestamp', 'period', 'day', 'month', 'year'],
    'formation': ['formation', 'zone', 'reservoir', 'layer', 'horizon', 'interval'],
    'area': ['area', 'block', 'field', 'platform', 'region', 'sector', 'asset'],
    'test': ['test', 'sample', 'measurement', 'analysis'],
    'production': ['prod', 'production', 'injection', 'allocation']
  };
  
  const name1 = normalizeJoinStr(col1.name);
  const name2 = normalizeJoinStr(col2.name);
  
  for (const [group, terms] of Object.entries(semanticGroups)) {
    const match1 = terms.some(t => name1.includes(t));
    const match2 = terms.some(t => name2.includes(t));
    
    if (match1 && match2) {
      // Only return if names are VERY similar (not just same semantic group)
      const nameSimilarity = levenshteinSimilarityJoin(col1.name, col2.name);
      if (nameSimilarity > 0.7) {
        return {
          leftColumn: col1.name,
          rightColumn: col2.name,
          method: 'LLM_HINT',
          score: 0.4, // Low score - this is just a hint
          reasoning: `Semantic group: ${group} (name similarity: ${Math.round(nameSimilarity * 100)}%)`
        };
      }
    }
  }
  
  return null;
};

/**
 * WEIGHTED VOTING - Combine all method results
 */
const voteJoinKeys = (candidates: JoinKeyCandidate[]): JoinKeyVotingResult | null => {
  if (candidates.length === 0) return null;
  
  // Group by method
  const votes: Record<string, number> = {};
  const reasoning: string[] = [];
  
  candidates.forEach(c => {
    votes[c.method] = c.score;
    reasoning.push(`${c.method}: ${c.reasoning}`);
  });
  
  // Calculate weighted score
  let totalScore = 0;
  let totalWeight = 0;
  
  for (const [method, score] of Object.entries(votes)) {
    const weight = JOIN_KEY_WEIGHTS[method as keyof typeof JOIN_KEY_WEIGHTS] || 0.1;
    totalScore += score * weight;
    totalWeight += weight;
  }
  
  // Consensus bonus - BUT only if at least one STRONG method agrees
  const consensus = Object.keys(votes).length;
  const hasStrongMethod = Object.keys(votes).some(m => STRONG_METHODS.has(m));
  
  // Only give consensus bonus if a strong method (ALIAS or CONTENT) voted
  const consensusBonus = (consensus > 1 && hasStrongMethod) ? 0.05 * (consensus - 1) : 0;
  
  // If only weak methods voted, apply a penalty
  const weakOnlyPenalty = !hasStrongMethod ? 0.3 : 0;
  
  const finalScore = totalWeight > 0 
    ? Math.min(Math.max((totalScore / totalWeight) + consensusBonus - weakOnlyPenalty, 0), 0.99) 
    : 0;
  
  return {
    leftColumn: candidates[0].leftColumn,
    rightColumn: candidates[0].rightColumn,
    finalScore,
    votes,
    consensus,
    reasoning
  };
};

// ============================================================================
// TYPES
// ============================================================================

export interface PipelineConfig {
  inputTables: TableDef[];
  targetSchema: TableDef;
  options: PipelineOptions;
}

export interface PipelineOptions {
  autoJoin: boolean;
  autoMap: boolean;
  autoClean: boolean;
  fillNulls: 'none' | 'zero' | 'mean' | 'forward';
  deduplicateBy: string[] | null;
  dateFormat: string;
}

export interface JoinPlan {
  leftTable: string;
  rightTable: string;
  leftKey: string;
  rightKey: string;
  joinType: 'left' | 'inner' | 'outer';
  confidence: number;
  reasoning: string;
}

export interface MappingDecision {
  sourceTable: string;
  sourceColumn: string;
  targetColumn: string;
  confidence: number;
  transformationType: string;
  reasoning: string;
}

// High-level executable plan for code generation / export.
export interface TransformStep {
  type: 'rename' | 'cast' | 'filter' | 'derive' | 'fillna' | 'deduplicate';
  sourceColumn?: string;
  targetColumn?: string;
  targetType?: string;
  expression?: string;
  defaultValue?: any;
}

export interface PipelinePlan {
  inputTables: TableDef[];
  targetSchema: TableDef | null;
  joins: JoinPlan[];
  transformations: TransformStep[];
}

export interface CleaningAction {
  column: string;
  action: string;
  before: string;
  after: string;
  rowsAffected: number;
}

export interface QualityMetrics {
  completeness: number;
  validity: number;
  duplicates: number;
  nullsRemaining: number;
}

export interface PipelineReport {
  // Summary
  summary: {
    inputTables: number;
    inputRows: number;
    inputColumns: number;
    outputRows: number;
    outputColumns: number;
    executionTimeMs: number;
    overallConfidence: number;
  };
  
  // Decisions
  joinPlan: JoinPlan[];
  mappingDecisions: MappingDecision[];
  cleaningActions: CleaningAction[];
  unmappedSourceColumns: string[];
  unmappedTargetColumns: string[];
  
  // Warnings & Errors
  warnings: string[];
  errors: string[];
  
  // Data Quality
  qualityMetrics: QualityMetrics;
}

export interface PipelineResult {
  success: boolean;
  data: Record<string, any>[];
  columns: string[];
  report: PipelineReport;
}

// ============================================================================
// MAIN PIPELINE ENGINE
// ============================================================================

export class PipelineEngine {
  private inputTables: Map<string, TableDef> = new Map();
  private inputData: Map<string, Record<string, any>[]> = new Map();
  private inputMetadata: Map<string, TableMetadata> = new Map();
  private targetSchema: TableDef | null = null;
  private report: PipelineReport;

  constructor() {
    this.report = this.initReport();
  }

  private initReport(): PipelineReport {
    return {
      summary: {
        inputTables: 0, inputRows: 0, inputColumns: 0,
        outputRows: 0, outputColumns: 0, executionTimeMs: 0, overallConfidence: 0
      },
      joinPlan: [],
      mappingDecisions: [],
      cleaningActions: [],
      unmappedSourceColumns: [],
      unmappedTargetColumns: [],
      warnings: [],
      errors: [],
      qualityMetrics: { completeness: 0, validity: 0, duplicates: 0, nullsRemaining: 0 }
    };
  }

  // ==========================================================================
  // STEP 1: LOAD & ANALYZE
  // ==========================================================================

  async loadInputData(tables: TableDef[], rawData: Map<string, any[][]>): Promise<void> {
    this.report.summary.inputTables = tables.length;

    for (const table of tables) {
      this.inputTables.set(table.id, table);

      // Convert raw rows to objects
      const headers = table.columns.map(c => c.name);
      const tableRawData = rawData.get(table.id) || [];
      const rows = tableRawData.map(row => {
        const obj: Record<string, any> = { _source_table: table.name };
        headers.forEach((h, i) => { obj[h] = row[i]; });
        return obj;
      });

      this.inputData.set(table.id, rows);
      this.report.summary.inputRows += rows.length;
      this.report.summary.inputColumns += table.columns.length;

      // Generate metadata
      const metadata = metadataService.generateTableMetadata(
        table.id, table.name, table.name, headers, tableRawData
      );
      this.inputMetadata.set(table.id, metadata);

      console.log(`[Pipeline] Loaded ${table.name}: ${rows.length} rows, ${headers.length} cols`);
    }
  }

  setTargetSchema(schema: TableDef): void {
    this.targetSchema = schema;
    this.report.summary.outputColumns = schema.columns.length;
  }

  /**
   * Build a high-level pipeline plan suitable for code export.
   * This surfaces join and transform decisions in a stable shape
   * without mutating the underlying report.
   */
  getPlan(): PipelinePlan {
    const inputTables = Array.from(this.inputTables.values());

    // For now, expose the existing joinPlan decisions and a minimal
    // transformation list derived from mappingDecisions/cleaningActions.
    const transformations: TransformStep[] = [];

    // 1) Map cleaning actions like fillna/deduplicate into TransformStep
    for (const action of this.report.cleaningActions) {
      if (action.action === 'FILL_NULLS') {
        transformations.push({
          type: 'fillna',
          sourceColumn: action.column,
          targetColumn: action.column,
          defaultValue: action.after
        });
      } else if (action.action === 'DEDUPLICATE') {
        transformations.push({
          type: 'deduplicate',
          expression: action.before // e.g., key expression description
        });
      }
    }

    // 2) Mapping decisions that imply type casts or renames
    for (const m of this.report.mappingDecisions) {
      if (m.transformationType === 'RENAME') {
        transformations.push({
          type: 'rename',
          sourceColumn: m.sourceColumn,
          targetColumn: m.targetColumn
        });
      } else if (m.transformationType === 'CAST') {
        transformations.push({
          type: 'cast',
          sourceColumn: m.sourceColumn,
          targetColumn: m.targetColumn,
          targetType: 'string'
        });
      }
    }

    return {
      inputTables,
      targetSchema: this.targetSchema,
      joins: this.report.joinPlan,
      transformations
    };
  }

  // ==========================================================================
  // STEP 2: AUTO-DETECT JOIN KEYS (MULTI-METHOD WEIGHTED VOTING)
  // ==========================================================================

  /**
   * Plan joins using multiple detection methods with weighted voting
   * Similar approach to MappingCanvas: PATTERN, ALIAS, CONTENT, STATISTICS, CARDINALITY, LLM_HINT
   * 
   * For large datasets, offloads to backend for performance
   */
  async planJoins(): Promise<JoinPlan[]> {
    const tables = Array.from(this.inputTables.values());
    if (tables.length < 2) return [];

    // Calculate total rows to decide on backend offloading
    let totalRows = 0;
    this.inputData.forEach(data => { totalRows += data.length; });

    console.log(`[Pipeline] Starting join detection: ${tables.length} tables, ${totalRows} total rows`);

    // Try backend for large datasets
    if (totalRows > BACKEND_THRESHOLDS.TOTAL_ROWS_THRESHOLD) {
      const backendJoins = await this.planJoinsViaBackend(tables);
      if (backendJoins) {
        console.log(`[Pipeline] Backend detected ${backendJoins.length} joins`);
        return backendJoins;
      }
      console.log('[Pipeline] Backend unavailable, falling back to local join detection');
    }

    // Local join detection
    return this.planJoinsLocal();
  }

  /**
   * Offload join detection to backend
   */
  private async planJoinsViaBackend(tables: TableDef[]): Promise<JoinPlan[] | null> {
    try {
      // Prepare data for backend
      const backendTables = tables.map(t => ({
        id: t.id,
        headers: t.columns.map(c => c.name),
        rows: (this.inputData.get(t.id) || []).map(row => 
          t.columns.map(c => row[c.name])
        )
      }));

      const result = await detectJoinsViaBackend(backendTables);
      
      if (!result) return null;

      // Convert backend response to JoinPlan[]
      const joinPlan: JoinPlan[] = result.joins.map(j => ({
        leftTable: j.leftTable,
        rightTable: j.rightTable,
        leftKey: j.leftKey,
        rightKey: j.rightKey,
        joinType: j.joinType as 'left' | 'inner' | 'outer',
        confidence: j.confidence,
        reasoning: `Backend[${j.method}]: ${j.reasoning}`
      }));

      this.report.joinPlan = joinPlan;
      return joinPlan;
    } catch (error) {
      console.error('[Pipeline] Backend join detection error:', error);
      return null;
    }
  }

  /**
   * Local join detection (for small datasets or when backend unavailable)
   */
  private planJoinsLocal(): JoinPlan[] {
    const tables = Array.from(this.inputTables.values());
    const joinPlan: JoinPlan[] = [];
    console.log('[Pipeline] Starting LOCAL multi-method join key detection...');

    // Load predefined relationships from Knowledge Map v3.0
    const knownRelationships = (canonicalSchemasData as any).tableRelationships || [];

    // Common join key patterns (Oil & Gas domain)
    const KEY_PATTERNS = [
      { keywords: ['entity', 'entity_id', 'asset', 'id', 'code', 'identifier'], priority: 1, weight: 0.95 },
      { keywords: ['date', 'time', 'stamp', 'period', 'test_date', 'datetime'], priority: 2, weight: 0.9 },
      { keywords: ['formation', 'zone', 'reservoir', 'layer', 'minor_formation'], priority: 3, weight: 0.85 },
      { keywords: ['area', 'block', 'field', 'platform', 'sector'], priority: 4, weight: 0.8 },
    ];

    // Find matching keys between table pairs
    for (let i = 0; i < tables.length; i++) {
      for (let j = i + 1; j < tables.length; j++) {
        const t1 = tables[i];
        const t2 = tables[j];
        const meta1 = this.inputMetadata.get(t1.id);
        const meta2 = this.inputMetadata.get(t2.id);
        const data1 = this.inputData.get(t1.id) || [];
        const data2 = this.inputData.get(t2.id) || [];

        console.log(`[Pipeline] Analyzing join candidates: ${t1.name} ↔ ${t2.name}`);

        // First: Check if Knowledge Map has predefined relationship
        const t1NameNorm = this.normalizeTableName(t1.name);
        const t2NameNorm = this.normalizeTableName(t2.name);
        
        const knownRel = knownRelationships.find((rel: any) => {
           const leftMatch = t1NameNorm.includes(this.normalizeTableName(rel.leftTable)) || 
                             this.normalizeTableName(rel.leftTable).includes(t1NameNorm);
           const rightMatch = t2NameNorm.includes(this.normalizeTableName(rel.rightTable)) || 
                              this.normalizeTableName(rel.rightTable).includes(t2NameNorm);
           const reverseLeft = t2NameNorm.includes(this.normalizeTableName(rel.leftTable)) || 
                               this.normalizeTableName(rel.leftTable).includes(t2NameNorm);
           const reverseRight = t1NameNorm.includes(this.normalizeTableName(rel.rightTable)) || 
                                this.normalizeTableName(rel.rightTable).includes(t1NameNorm);
           return (leftMatch && rightMatch) || (reverseLeft && reverseRight);
        });

        if (knownRel) {
          // Use predefined join keys with high confidence
          for (const joinKey of knownRel.joinKeys) {
            const col1 = this.findColumnByAliases(t1.columns, joinKey);
            const col2 = this.findColumnByAliases(t2.columns, joinKey);

            if (col1 && col2) {
              const confidence = this.calculateJoinConfidence(t1.id, col1, t2.id, col2);
              joinPlan.push({
                leftTable: t1.id,
                rightTable: t2.id,
                leftKey: col1,
                rightKey: col2,
                joinType: knownRel.joinType || 'left',
                confidence: Math.max(confidence, 0.85),
                reasoning: `Knowledge Map: ${knownRel.description || 'Predefined'}. Overlap: ${Math.round(confidence * 100)}%`
              });
            }
          }
          continue; // Skip multi-method for predefined relationships
        }

        // =====================================================================
        // MULTI-METHOD JOIN KEY DETECTION (like MappingCanvas voting)
        // =====================================================================
        
        // Collect all potential column pairs
        const columnPairs: Map<string, JoinKeyCandidate[]> = new Map();

        for (const col1 of t1.columns) {
          for (const col2 of t2.columns) {
            const pairKey = `${col1.name}|${col2.name}`;
            const candidates: JoinKeyCandidate[] = [];

            // Method 1: PATTERN - Domain-specific key patterns
            const patternMatch = detectByPattern(col1, col2, KEY_PATTERNS);
            if (patternMatch) candidates.push(patternMatch);

            // Method 2: ALIAS - Schema registry matching
            const aliasMatch = detectByAlias(col1, col2);
            if (aliasMatch) candidates.push(aliasMatch);

            // Method 3: CONTENT - Value overlap analysis (like DUMAS)
            const contentMatch = detectByContent(col1, col2, data1, data2, t1.id, t2.id);
            if (contentMatch) candidates.push(contentMatch);

            // Method 4: STATISTICS - Distribution matching (like EMBDI)
            const meta1Col = meta1?.columns.find(m => m.columnName === col1.name);
            const meta2Col = meta2?.columns.find(m => m.columnName === col2.name);
            const statsMatch = detectByStatistics(col1, col2, meta1Col, meta2Col);
            if (statsMatch) candidates.push(statsMatch);

            // Method 5: CARDINALITY - FK relationship detection
            const cardMatch = detectByCardinality(col1, col2, data1, data2, t1.id, t2.id);
            if (cardMatch) candidates.push(cardMatch);

            // Method 6: LLM_HINT - Semantic name matching
            const semanticMatch = detectBySemanticHint(col1, col2);
            if (semanticMatch) candidates.push(semanticMatch);

            if (candidates.length > 0) {
              columnPairs.set(pairKey, candidates);
            }
          }
        }

        // WEIGHTED VOTING for each column pair
        for (const [pairKey, candidates] of columnPairs.entries()) {
          const votingResult = voteJoinKeys(candidates);
          
          // STRICTER THRESHOLD: Require 0.55+ score (was 0.35)
          // This ensures only high-confidence join keys are selected
          if (votingResult && votingResult.finalScore > 0.55) {
            const methodsUsed = Object.keys(votingResult.votes).join('+');
            
            joinPlan.push({
              leftTable: t1.id,
              rightTable: t2.id,
              leftKey: votingResult.leftColumn,
              rightKey: votingResult.rightColumn,
              joinType: 'left',
              confidence: votingResult.finalScore,
              reasoning: `Voting[${methodsUsed}] (${votingResult.consensus} methods). ` +
                        votingResult.reasoning.slice(0, 2).join('; ')
            });

            console.log(`[Pipeline] Join candidate: ${votingResult.leftColumn} ↔ ${votingResult.rightColumn} ` +
                       `(score: ${(votingResult.finalScore * 100).toFixed(0)}%, methods: ${methodsUsed})`);
          }
        }
      }
    }
    
    // OPTIMIZATION: Clear content cache after join detection
    contentValueCache.clear();

    // Sort by confidence and remove duplicates
    joinPlan.sort((a, b) => b.confidence - a.confidence);
    
    // Dedupe by table pair + key pair
    const seen = new Set<string>();
    const uniquePlan = joinPlan.filter(j => {
      const key = `${j.leftTable}|${j.rightTable}|${j.leftKey}|${j.rightKey}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    this.report.joinPlan = uniquePlan;

    if (uniquePlan.length === 0) {
      this.report.warnings.push('No join keys detected. Tables will be merged by row index.');
    } else {
      console.log(`[Pipeline] Detected ${uniquePlan.length} join key(s) using multi-method voting`);
    }

    return uniquePlan;
  }  // end planJoinsLocal

  private normalizeTableName(name: string): string {
    return name.toLowerCase()
      .replace(/[_\-\s]+/g, '')
      .replace(/results?$/i, '')
      .replace(/data$/i, '');
  }

  private findColumnByAliases(columns: ColumnDef[], targetKey: string): string | null {
    // Use Schema Registry to find aliases for this key across all schemas
    // This is more robust than checking a single hardcoded schema
    const registryMatches = schemaRegistry.lookupByAlias(targetKey);
    
    // Collect all known aliases for this target key from the registry
    const knownAliases = new Set<string>([targetKey]);
    registryMatches.forEach(match => {
      if (match.columnName === targetKey) {
        // If the registry entry is for this column, add its aliases
        if (match.metadata.aliases) {
          match.metadata.aliases.forEach(a => knownAliases.add(a));
        }
      }
    });

    const targetNorm = targetKey.toLowerCase().replace(/[_\-]/g, '');

    for (const col of columns) {
      const colNorm = col.name.toLowerCase().replace(/[_\-]/g, '');
      
      // Direct match
      if (colNorm === targetNorm) return col.name;
      
      // Alias match
      for (const alias of knownAliases) {
        if (colNorm === alias.toLowerCase().replace(/[_\-]/g, '')) return col.name;
      }
    }
    return null;
  }

  private inferJoinsByCardinality(
    t1: TableDef, t2: TableDef,
    meta1: TableMetadata | undefined, meta2: TableMetadata | undefined
  ): JoinPlan[] {
    const inferredJoins: JoinPlan[] = [];

    // Get string columns that could be keys
    const stringCols1 = t1.columns.filter(c => c.type === DataType.STRING);
    const stringCols2 = t2.columns.filter(c => c.type === DataType.STRING);

    for (const col1 of stringCols1) {
      const meta1Col = meta1?.columns.find(m => m.columnName === col1.name);
      if (!meta1Col || (meta1Col.categorical?.uniqueRatio ?? 0) < 0.1) continue; // Too few distinct values

      for (const col2 of stringCols2) {
        const meta2Col = meta2?.columns.find(m => m.columnName === col2.name);
        if (!meta2Col || (meta2Col.categorical?.uniqueRatio ?? 0) < 0.1) continue;

        // Check if distinct values overlap significantly
        const overlap = this.calculateJoinConfidence(t1.id, col1.name, t2.id, col2.name);
        
        if (overlap > 0.5) {
          inferredJoins.push({
            leftTable: t1.id,
            rightTable: t2.id,
            leftKey: col1.name,
            rightKey: col2.name,
            joinType: 'left',
            confidence: overlap * 0.7, // Lower weight for inferred joins
            reasoning: `Cardinality inference: ${Math.round(overlap * 100)}% value overlap ` +
              `between ${col1.name} (${meta1Col.categorical?.uniqueCount ?? '?'} unique) and ` +
              `${col2.name} (${meta2Col.categorical?.uniqueCount ?? '?'} unique)`
          });
        }
      }
    }

    return inferredJoins;
  }

  private findKeyColumn(columns: ColumnDef[], metadata: TableMetadata | undefined, keywords: string[]): string | null {
    for (const kw of keywords) {
      // Check column names
      const col = columns.find(c => c.name.toLowerCase().includes(kw.toLowerCase()));
      if (col) {
        // Verify it's not too sparse
        const meta = metadata?.columns.find(m => m.columnName === col.name);
        if (!meta || meta.quality.completeness > 0.8) {
          return col.name;
        }
      }
    }
    return null;
  }

  private calculateJoinConfidence(t1Id: string, col1: string, t2Id: string, col2: string): number {
    const data1 = this.inputData.get(t1Id) || [];
    const data2 = this.inputData.get(t2Id) || [];

    const vals1 = new Set(data1.map(r => String(r[col1] || '').toLowerCase().trim()).filter(Boolean));
    const vals2 = new Set(data2.map(r => String(r[col2] || '').toLowerCase().trim()).filter(Boolean));

    if (vals1.size === 0 || vals2.size === 0) return 0;

    let overlap = 0;
    vals1.forEach(v => { if (vals2.has(v)) overlap++; });

    return overlap / Math.min(vals1.size, vals2.size);
  }

  // ==========================================================================
  // INTERNAL: DIRECT COLUMN MAPPING (using Knowledge Map v2.0)
  // ==========================================================================

  /**
   * Generate mappings by matching source columns to target columns
   * Uses:
   * 1. Schema Registry aliases (from Knowledge Map)
   * 2. Keywords matching
   * 3. Pattern matching (regex from Knowledge Map)
   * 4. Name similarity (fallback)
   * 5. Type compatibility
   */
  private generateDirectMappings(sourceColumns: ColumnDef[], targetColumns: ColumnDef[]): Mapping[] {
    const mappings: Mapping[] = [];
    const usedTargets = new Set<string>();

    // Load Knowledge Map schema metadata
    // Use the ID from the currently selected target schema
    const schemaId = this.targetSchema?.id || 'unknown';
    const knowledgeMap = (canonicalSchemasData as any).schemas?.[schemaId]?.columns || {};
    const tableRelationships = (canonicalSchemasData as any).tableRelationships || [];

    // Helper: Normalize column name for matching
    const normalize = (name: string): string => {
      return name.toLowerCase()
        .replace(/[_\-\s]+/g, '')  // Remove separators
        .replace(/dim/g, '')       // Remove dim prefix
        .replace(/fact/g, '');     // Remove fact prefix
    };

    // Helper: Score based on Knowledge Map aliases
    const scoreByAliases = (srcName: string, tgtName: string): number => {
      const meta = knowledgeMap[tgtName];
      if (!meta?.aliases) return 0;

      const srcNorm = normalize(srcName);
      for (const alias of meta.aliases) {
        if (normalize(alias) === srcNorm) return 0.95;
        if (srcNorm.includes(normalize(alias)) || normalize(alias).includes(srcNorm)) return 0.85;
      }
      return 0;
    };

    // Helper: Score based on Knowledge Map keywords
    const scoreByKeywords = (srcName: string, tgtName: string): number => {
      const meta = knowledgeMap[tgtName];
      if (!meta?.keywords) return 0;

      const srcNorm = srcName.toLowerCase();
      let matchCount = 0;
      for (const kw of meta.keywords) {
        if (srcNorm.includes(kw.toLowerCase())) matchCount++;
      }
      return matchCount > 0 ? Math.min(0.7 + (matchCount * 0.1), 0.9) : 0;
    };

    // Helper: Score based on pattern matching
    const scoreByPatterns = (sampleValues: any[], tgtName: string): number => {
      const meta = knowledgeMap[tgtName];
      if (!meta?.patterns || sampleValues.length === 0) return 0;

      for (const pattern of meta.patterns) {
        try {
          const regex = new RegExp(pattern, 'i');
          const matchCount = sampleValues.filter(v => v && regex.test(String(v))).length;
          if (matchCount > sampleValues.length * 0.5) return 0.8;
        } catch (e) {
          // Invalid regex, skip
        }
      }
      return 0;
    };

    // Helper: Score based on allowed values match
    const scoreByAllowedValues = (sampleValues: any[], tgtName: string): number => {
      const meta = knowledgeMap[tgtName];
      if (!meta?.allowedValues || sampleValues.length === 0) return 0;

      const allowed = new Set(meta.allowedValues.map((v: string) => v.toLowerCase()));
      const matchCount = sampleValues.filter(v => v && allowed.has(String(v).toLowerCase())).length;
      return matchCount > sampleValues.length * 0.3 ? 0.85 : 0;
    };

    // Helper: Fuzzy name similarity (fallback)
    const nameSimScore = (srcName: string, tgtName: string): number => {
      const srcNorm = normalize(srcName);
      const tgtNorm = normalize(tgtName);

      // Exact match
      if (srcNorm === tgtNorm) return 1.0;

      // Substring match
      if (srcNorm.includes(tgtNorm) || tgtNorm.includes(srcNorm)) return 0.75;

      // Character overlap
      let matches = 0;
      const shorter = srcNorm.length < tgtNorm.length ? srcNorm : tgtNorm;
      const longer = srcNorm.length < tgtNorm.length ? tgtNorm : srcNorm;
      for (const char of shorter) {
        if (longer.includes(char)) matches++;
      }
      const similarity = matches / Math.max(srcNorm.length, tgtNorm.length);
      return similarity > 0.5 ? similarity * 0.6 : 0;
    };

    // Main matching loop
    for (const srcCol of sourceColumns) {
      let bestMatch: { target: ColumnDef; score: number; reasons: string[]; method: string } | null = null;

      for (const tgtCol of targetColumns) {
        if (usedTargets.has(tgtCol.id)) continue;

        const reasons: string[] = [];
        let totalScore = 0;
        let matchMethod = '';

        // 1. Try Schema Registry fast lookup (O(1))
        const registryMatches = schemaRegistry.lookupByAlias(srcCol.name);
        const registryMatch = registryMatches.find(m => m.columnName === tgtCol.name);
        if (registryMatch) {
          totalScore = 0.95;
          matchMethod = 'registry_alias';
          reasons.push(`Alias match via Schema Registry`);
        }

        // 2. Try Knowledge Map aliases
        if (totalScore < 0.9) {
          const aliasScore = scoreByAliases(srcCol.name, tgtCol.name);
          if (aliasScore > totalScore) {
            totalScore = aliasScore;
            matchMethod = 'knowledge_map_alias';
            reasons.push(`Alias match from Knowledge Map`);
          }
        }

        // 3. Try Knowledge Map keywords
        if (totalScore < 0.8) {
          const kwScore = scoreByKeywords(srcCol.name, tgtCol.name);
          if (kwScore > totalScore) {
            totalScore = kwScore;
            matchMethod = 'keywords';
            reasons.push(`Keyword match: ${knowledgeMap[tgtCol.name]?.keywords?.join(', ')}`);
          }
        }

        // 4. Try pattern matching on sample values
        if (totalScore < 0.75 && srcCol.sampleValues && srcCol.sampleValues.length > 0) {
          const patternScore = scoreByPatterns(srcCol.sampleValues, tgtCol.name);
          if (patternScore > totalScore) {
            totalScore = patternScore;
            matchMethod = 'pattern';
            reasons.push(`Pattern match on sample values`);
          }
        }

        // 5. Try allowed values matching
        if (totalScore < 0.75 && srcCol.sampleValues && srcCol.sampleValues.length > 0) {
          const allowedScore = scoreByAllowedValues(srcCol.sampleValues, tgtCol.name);
          if (allowedScore > totalScore) {
            totalScore = allowedScore;
            matchMethod = 'allowed_values';
            reasons.push(`Allowed values match`);
          }
        }

        // 6. Fallback: Fuzzy name similarity
        if (totalScore < 0.5) {
          const nameScore = nameSimScore(srcCol.name, tgtCol.name);
          if (nameScore > totalScore) {
            totalScore = nameScore;
            matchMethod = 'name_similarity';
            if (nameScore >= 0.9) reasons.push('Exact name match');
            else if (nameScore >= 0.7) reasons.push('Substring match');
            else reasons.push('Fuzzy name similarity');
          }
        }

        // 7. Type compatibility bonus
        if (srcCol.type === tgtCol.type && totalScore > 0.3) {
          totalScore += 0.05;
          reasons.push('Type compatible');
        }

        // Record best match
        if (totalScore > 0.4 && (!bestMatch || totalScore > bestMatch.score)) {
          bestMatch = { target: tgtCol, score: totalScore, reasons, method: matchMethod };
        }
      }

      // Create mapping for best match
      if (bestMatch) {
        usedTargets.add(bestMatch.target.id);

        // Detect transformation needed (using Knowledge Map unit conversions)
        const transformation = this.detectTransformationWithKnowledgeMap(
          srcCol, bestMatch.target, knowledgeMap
        );

        mappings.push({
          id: `pipe_${srcCol.id}_${bestMatch.target.id}`,
          sourceColumnId: srcCol.id,
          targetColumnId: bestMatch.target.id,
          transformation,
          confidence: Math.min(bestMatch.score, 1.0),
          isConfirmed: bestMatch.score > 0.9,
          algorithm: 'PIPELINE',
          reasons: bestMatch.reasons
        });
      }
    }

    return mappings;
  }

  /**
   * Detect transformation using Knowledge Map unit conversion metadata
   */
  private detectTransformationWithKnowledgeMap(
    source: ColumnDef, 
    target: ColumnDef,
    knowledgeMap: Record<string, any>
  ): Transformation {
    const srcName = source.name.toLowerCase();
    const tgtName = target.name.toLowerCase();
    const tgtMeta = knowledgeMap[target.name];

    // Check for unit conversions defined in Knowledge Map
    if (tgtMeta?.unitConversions) {
      for (const [unit, conversion] of Object.entries(tgtMeta.unitConversions)) {
        const unitNorm = unit.toLowerCase();
        if (srcName.includes(unitNorm) || srcName.endsWith(`_${unitNorm}`)) {
          return {
            type: 'unit_conversion',
            expression: (conversion as any).formula || `value * ${(conversion as any).factor}`,
            description: `Convert ${unit} to ${tgtMeta.unit || 'target unit'}`
          };
        }
      }
    }

    // Fallback detection for common conversions
    if ((srcName.includes('bara') && tgtName.includes('psia')) ||
        (srcName.includes('bar') && tgtName.includes('psi'))) {
      return { type: 'unit_conversion', expression: 'value * 14.5038', description: 'Convert bar to psia' };
    }
    
    if ((srcName.includes('m3') && tgtName.includes('stb')) ||
        (srcName.includes('sm3') && tgtName.includes('stb'))) {
      return { type: 'unit_conversion', expression: 'value * 6.28981', description: 'Convert m³ to STB' };
    }
    
    if ((srcName.includes('celsius') || srcName.endsWith('_c')) && 
        (tgtName.includes('fahrenheit') || tgtName.endsWith('_f'))) {
      return { type: 'unit_conversion', expression: '(value * 9/5) + 32', description: 'Convert °C to °F' };
    }
    
    if ((srcName.includes('meter') || srcName.endsWith('_m')) && 
        (tgtName.includes('feet') || tgtName.endsWith('_ft'))) {
      return { type: 'unit_conversion', expression: 'value * 3.28084', description: 'Convert m to ft' };
    }

    return { type: 'direct', description: 'Direct mapping' };
  }

  // ==========================================================================
  // STEP 3: AUTO-MAP COLUMNS
  // ==========================================================================

  async planMappings(): Promise<Mapping[]> {
    if (!this.targetSchema) {
      this.report.errors.push('No target schema set');
      return [];
    }

    const allSourceColumns: ColumnDef[] = [];
    this.inputTables.forEach(table => {
      allSourceColumns.push(...table.columns);
    });

    // Direct column mapping (built-in, no external dependencies)
    const mappings = this.generateDirectMappings(allSourceColumns, this.targetSchema.columns);

    // Record decisions in report
    mappings.forEach(m => {
      const srcCol = allSourceColumns.find(c => c.id === m.sourceColumnId);
      const tgtCol = this.targetSchema!.columns.find(c => c.id === m.targetColumnId);

      if (srcCol && tgtCol) {
        this.report.mappingDecisions.push({
          sourceTable: srcCol.tableName || 'unknown',
          sourceColumn: srcCol.name,
          targetColumn: tgtCol.name,
          confidence: m.confidence,
          transformationType: m.transformation.type,
          reasoning: m.reasons?.join('; ') || 'Auto-matched by name/type similarity'
        });
      }
    });

    // Find unmapped columns
    const mappedSourceIds = new Set(mappings.map(m => m.sourceColumnId));
    const mappedTargetIds = new Set(mappings.map(m => m.targetColumnId));

    this.report.unmappedSourceColumns = allSourceColumns
      .filter(c => !mappedSourceIds.has(c.id))
      .map(c => `${c.tableName}.${c.name}`);

    this.report.unmappedTargetColumns = this.targetSchema.columns
      .filter(c => !mappedTargetIds.has(c.id))
      .map(c => c.name);

    if (this.report.unmappedTargetColumns.length > 0) {
      this.report.warnings.push(
        `${this.report.unmappedTargetColumns.length} target columns have no source mapping`
      );
    }

    return mappings;
  }

  // ==========================================================================
  // STEP 4: EXECUTE MERGE
  // ==========================================================================

  async executeMerge(joinPlan: JoinPlan[], mappings: Mapping[], options: PipelineOptions): Promise<Record<string, any>[]> {
    const tables = Array.from(this.inputTables.values());
    if (tables.length === 0) return [];

    // PREVIEW MODE: Limit data to prevent long processing times
    const previewLimit = (options as any).previewLimit || 0;
    const isPreview = (options as any).previewMode === true;
    
    // Start with first table (limited if preview mode)
    let firstTableData = this.inputData.get(tables[0].id) || [];
    if (isPreview && previewLimit > 0 && firstTableData.length > previewLimit) {
      console.log(`[Pipeline] PREVIEW MODE: Limiting first table from ${firstTableData.length} to ${previewLimit} rows`);
      firstTableData = firstTableData.slice(0, previewLimit);
    }
    let mergedData = [...firstTableData];
    
    console.log(`[Pipeline] Starting merge with ${tables.length} tables${isPreview ? ' (PREVIEW MODE)' : ''}`);
    console.log(`[Pipeline] First table has ${mergedData.length} rows`);
    if (mergedData.length > 0) {
      console.log(`[Pipeline] Sample row keys:`, Object.keys(mergedData[0]));
    }

    // If no joins but multiple tables, concatenate all data (union)
    if (joinPlan.length === 0 && tables.length > 1) {
      console.log(`[Pipeline] No joins - performing UNION of all tables`);
      for (let i = 1; i < tables.length; i++) {
        const tableData = this.inputData.get(tables[i].id) || [];
        mergedData = [...mergedData, ...tableData];
      }
    }

    // Group joins by table pair to create COMPOSITE KEYS
      // e.g., joins on (entity_id, date) should be ONE join with composite key, not two separate joins
    const joinsByTablePair = new Map<string, JoinPlan[]>();
    for (const join of joinPlan) {
      const pairKey = `${join.leftTable}|${join.rightTable}`;
      if (!joinsByTablePair.has(pairKey)) {
        joinsByTablePair.set(pairKey, []);
      }
      joinsByTablePair.get(pairKey)!.push(join);
    }

    // Perform COMPOSITE joins (multiple columns per table pair)
    for (const [pairKey, joins] of joinsByTablePair) {
      const firstJoin = joins[0];
      if (firstJoin.leftTable !== tables[0].id) continue; // Skip if not joining to primary

      const rightData = this.inputData.get(firstJoin.rightTable) || [];
      
      // Build COMPOSITE key from all join columns for this table pair
      const leftKeys = joins.map(j => j.leftKey);
      const rightKeys = joins.map(j => j.rightKey);
      
      console.log(`[Pipeline] COMPOSITE JOIN: ${firstJoin.leftTable}.[${leftKeys.join(', ')}] with ${firstJoin.rightTable}.[${rightKeys.join(', ')}]`);
      
      // HIGH PRIORITY: Try Spark JOIN for large datasets
      const totalJoinSize = mergedData.length * rightData.length;
      if (totalJoinSize > 10000) {
        console.log(`[Pipeline] Large join detected (${totalJoinSize} combinations), attempting Spark JOIN...`);
        
        const sparkJoinRequest: SparkJoinRequest = {
          left_table: mergedData,
          right_table: rightData,
          join_keys: joins.map(j => ({ left: j.leftKey, right: j.rightKey })),
          join_type: 'inner',
          preview_limit: isPreview && previewLimit > 0 ? previewLimit : undefined
        };
        
        try {
          const sparkResult = await performSparkJoin(sparkJoinRequest);
          if (sparkResult && sparkResult.success) {
            console.log(`[Pipeline] ✅ Spark JOIN succeeded: ${sparkResult.row_count} rows in ${sparkResult.execution_time_ms}ms (${sparkResult.engine})`);
            mergedData = sparkResult.data;
            continue; // Skip local join processing
          } else {
            console.log(`[Pipeline] Spark JOIN not available, falling back to local processing`);
          }
        } catch (error) {
          console.warn(`[Pipeline] Spark JOIN error, falling back to local:`, error);
        }
      }

      // Build index on right table using COMPOSITE key
      const rightIndex = new Map<string, Record<string, any>[]>();
      rightData.forEach(row => {
        const keyParts = rightKeys.map(k => String(row[k] || '').toLowerCase().trim());
        const compositeKey = keyParts.join('|||');
        if (!rightIndex.has(compositeKey)) rightIndex.set(compositeKey, []);
        rightIndex.get(compositeKey)!.push(row);
      });

      // Perform INNER JOIN (only keep rows that match on ALL join keys)
      // Changed from LEFT JOIN to INNER JOIN since no matching data = no rows
      const newMerged: Record<string, any>[] = [];
      let matchCount = 0;
      let noMatchCount = 0;
      
      mergedData.forEach(leftRow => {
        const keyParts = leftKeys.map(k => String(leftRow[k] || '').toLowerCase().trim());
        const compositeKey = keyParts.join('|||');
        const rightMatches = rightIndex.get(compositeKey);

        if (rightMatches && rightMatches.length > 0) {
          // Cap matches per row to prevent explosion (max 100 matches per key)
          const limitedMatches = rightMatches.slice(0, 100);
          limitedMatches.forEach(rightRow => {
            const merged = { ...leftRow };
            Object.entries(rightRow).forEach(([col, val]) => {
              if (col === '_source_table') return;
              // Avoid overwriting existing columns
              const targetCol = col in merged ? `${col}_joined` : col;
              merged[targetCol] = val;
            });
            newMerged.push(merged);
            matchCount++;
          });
        } else {
          // NO MATCH - for INNER JOIN behavior, don't keep unmatched rows
          // If you want LEFT JOIN, uncomment: newMerged.push({ ...leftRow });
          noMatchCount++;
        }
        
        // Safety limit to prevent memory explosion
        if (newMerged.length > 2000000) {
          console.warn(`[Pipeline] Join producing too many rows (${newMerged.length}), possible wrong join key`);
          return;
        }
      });

      console.log(`[Pipeline] Join stats: ${matchCount} matched, ${noMatchCount} unmatched (dropped)`);
      
      // FALLBACK: If composite join failed (0 matches), try best single key
      if (newMerged.length === 0 && joins.length > 1) {
        console.warn(`[Pipeline] ⚠️ Composite join failed (0 matches). Trying best single join key...`);
        
        // Use the join with highest confidence (first in sorted list)
        const bestJoin = joins[0];
        const singleLeftKey = [bestJoin.leftKey];
        const singleRightKey = [bestJoin.rightKey];
        
        console.log(`[Pipeline] FALLBACK JOIN: ${firstJoin.leftTable}.[${singleLeftKey[0]}] with ${firstJoin.rightTable}.[${singleRightKey[0]}] (confidence: ${Math.round(bestJoin.confidence * 100)}%)`);
        
        // Rebuild index with single key
        rightIndex.clear();
        rightData.forEach(row => {
          const key = String(row[singleRightKey[0]] || '').toLowerCase().trim();
          if (!rightIndex.has(key)) rightIndex.set(key, []);
          rightIndex.get(key)!.push(row);
        });
        
        // Re-attempt join with single key
        newMerged.length = 0;
        matchCount = 0;
        noMatchCount = 0;
        
        mergedData.forEach(leftRow => {
          const key = String(leftRow[singleLeftKey[0]] || '').toLowerCase().trim();
          const rightMatches = rightIndex.get(key);
          
          if (rightMatches && rightMatches.length > 0) {
            const limitedMatches = rightMatches.slice(0, 100);
            limitedMatches.forEach(rightRow => {
              const merged = { ...leftRow };
              Object.entries(rightRow).forEach(([col, val]) => {
                if (col === '_source_table') return;
                const targetCol = col in merged ? `${col}_joined` : col;
                merged[targetCol] = val;
              });
              newMerged.push(merged);
              matchCount++;
            });
          } else {
            noMatchCount++;
          }
        });
        
        console.log(`[Pipeline] Fallback join stats: ${matchCount} matched, ${noMatchCount} unmatched`);
      }
      
      mergedData = newMerged;
    }

    console.log(`[Pipeline] After joins: ${mergedData.length} rows`);

    // Apply mappings and cleaning
    // MEDIUM PRIORITY: Try Spark mappings for large datasets
    if (mergedData.length > 10000 && this.targetSchema && mappings.length > 0) {
      console.log(`[Pipeline] Large dataset detected (${mergedData.length} rows), attempting Spark MAPPINGS...`);
      
      const sparkMappingRequest: SparkMappingRequest = {
        data: mergedData,
        mappings: mappings.map(m => {
          const sourceCol = this.resolveColumnName(m.sourceColumnId) || '';
          const targetCol = this.resolveTargetColumnName(m.targetColumnId) || '';
          return {
            sourceColumn: sourceCol,
            targetColumn: targetCol,
            transformation: m.transformation
          };
        }).filter(m => m.sourceColumn && m.targetColumn),
        target_columns: this.targetSchema.columns.map(c => c.name)
      };
      
      try {
        const sparkResult = await performSparkMappings(sparkMappingRequest);
        if (sparkResult && sparkResult.success) {
          console.log(`[Pipeline] ✅ Spark MAPPINGS succeeded: ${sparkResult.row_count} rows in ${sparkResult.execution_time_ms}ms (${sparkResult.engine})`);
          mergedData = sparkResult.data;
          this.report.summary.outputRows = mergedData.length;
          return mergedData; // Skip local processing
        } else {
          console.log(`[Pipeline] Spark MAPPINGS not available, falling back to local processing`);
        }
      } catch (error) {
        console.warn(`[Pipeline] Spark MAPPINGS error, falling back to local:`, error);
      }
    }
    
    // For large datasets, try backend (legacy)
    if (mergedData.length > BACKEND_THRESHOLDS.ROW_THRESHOLD && this.targetSchema) {
      const backendResult = await this.applyMappingsViaBackend(mergedData, mappings, options);
      if (backendResult) {
        this.report.summary.outputRows = backendResult.length;
        return backendResult;
      }
      console.log('[Pipeline] Backend transform unavailable, using local processing');
    }

    // Local processing
    if (this.targetSchema) {
      console.log(`[Pipeline] Applying ${mappings.length} mappings to target schema`);
      mergedData = this.applyMappings(mergedData, mappings);
    }

    // Apply cleaning
    if (options.autoClean) {
      // HIGH PRIORITY: Try Spark cleaning for large datasets
      if (mergedData.length > 10000) {
        console.log(`[Pipeline] Large dataset detected (${mergedData.length} rows), attempting Spark CLEANING...`);
        
        const columnTypes: Record<string, string> = {};
        if (this.targetSchema) {
          this.targetSchema.columns.forEach(col => {
            if (col.type === DataType.NUMBER) columnTypes[col.name] = 'number';
            else if (col.type === DataType.DATE) columnTypes[col.name] = 'date';
            else if (col.type === DataType.BOOLEAN) columnTypes[col.name] = 'boolean';
            else columnTypes[col.name] = 'string';
          });
        }
        
        const sparkCleaningRequest: SparkCleaningRequest = {
          data: mergedData,
          operations: {
            fillNulls: options.fillNulls || 'none',
            deduplicateBy: options.deduplicateBy || []
          },
          column_types: columnTypes
        };
        
        try {
          const sparkResult = await performSparkCleaning(sparkCleaningRequest);
          if (sparkResult && sparkResult.success) {
            console.log(`[Pipeline] ✅ Spark CLEANING succeeded: ${sparkResult.row_count} rows in ${sparkResult.execution_time_ms}ms (${sparkResult.engine})`);
            mergedData = sparkResult.data;
            
            // Add cleaning actions to report
            sparkResult.cleaning_actions.forEach(action => {
              this.report.cleaningActions.push({
                column: action.column,
                action: action.action,
                before: 'N/A',
                after: 'N/A',
                rowsAffected: typeof action.rowsAffected === 'number' ? action.rowsAffected : 0
              });
            });
            
            this.report.summary.outputRows = mergedData.length;
            return mergedData; // Skip local cleaning
          } else {
            console.log(`[Pipeline] Spark CLEANING not available, falling back to local processing`);
          }
        } catch (error) {
          console.warn(`[Pipeline] Spark CLEANING error, falling back to local:`, error);
        }
      }
      
      // Local cleaning fallback
      mergedData = this.applyCleaningRules(mergedData, options);
    }

    this.report.summary.outputRows = mergedData.length;
    return mergedData;
  }

  /**
   * Offload mapping and cleaning to backend
   */
  private async applyMappingsViaBackend(
    data: Record<string, any>[],
    mappings: Mapping[],
    options: PipelineOptions
  ): Promise<Record<string, any>[] | null> {
    try {
      // Convert mappings to backend format
      const backendMappings = mappings.map(m => {
        const sourceCol = this.resolveColumnName(m.sourceColumnId);
        const targetCol = this.resolveTargetColumnName(m.targetColumnId);
        return {
          sourceColumn: sourceCol,
          targetColumn: targetCol,
          transformation: m.transformation
        };
      }).filter(m => m.sourceColumn && m.targetColumn);

      const result = await transformViaBackend(data, backendMappings, {
        fillNulls: options.fillNulls,
        deduplicateBy: options.deduplicateBy || undefined
      });

      if (result) {
        // Add cleaning actions to report
        result.cleaning_actions.forEach(action => {
          this.report.cleaningActions.push({
            column: action.column,
            action: action.action,
            before: 'N/A',
            after: 'N/A',
            rowsAffected: action.rowsAffected
          });
        });
        console.log(`[Pipeline] Backend transform: ${result.row_count} rows in ${result.execution_time_ms}ms`);
        return result.data;
      }
      return null;
    } catch (error) {
      console.error('[Pipeline] Backend transform error:', error);
      return null;
    }
  }

  private resolveColumnName(columnId: string): string | null {
    for (const table of this.inputTables.values()) {
      const col = table.columns.find(c => c.id === columnId);
      if (col) return col.name;
    }
    return null;
  }

  private resolveTargetColumnName(columnId: string): string | null {
    if (!this.targetSchema) return null;
    const col = this.targetSchema.columns.find(c => c.id === columnId);
    return col?.name || null;
  }

  private applyMappings(data: Record<string, any>[], mappings: Mapping[]): Record<string, any>[] {
    if (!this.targetSchema) return data;
    
    const startTime = Date.now();
    console.log(`[Pipeline] Applying ${mappings.length} mappings to ${data.length} rows...`);

    // OPTIMIZATION: Pre-compute all lookups ONCE before the loop
    const sourceColLookup = new Map<string, string>(); // id -> name
    const sourceColByName = new Map<string, string>(); // normalized name -> original name
    this.inputTables.forEach(table => {
      table.columns.forEach(col => {
        sourceColLookup.set(col.id, col.name);
        sourceColByName.set(col.name.toLowerCase(), col.name);
      });
    });

    // Build target column lookup
    const targetColLookup = new Map<string, string>(); // id -> name
    this.targetSchema.columns.forEach(col => {
      targetColLookup.set(col.id, col.name);
    });

    // OPTIMIZATION: Pre-compute mapping resolutions ONCE
    interface ResolvedMapping {
      sourceColName: string;
      targetColName: string;
      transformation: Mapping['transformation'];
    }
    
    const resolvedMappings: ResolvedMapping[] = [];
    
    for (const mapping of mappings) {
      let sourceColName: string | null = sourceColLookup.get(mapping.sourceColumnId) || null;
      
      if (!sourceColName && mapping.reasons) {
        const reasonText = mapping.reasons.join(' ');
        for (const table of this.inputTables.values()) {
          for (const col of table.columns) {
            if (reasonText.includes(col.name)) {
              sourceColName = col.name;
              break;
            }
          }
          if (sourceColName) break;
        }
      }

      let targetColName = targetColLookup.get(mapping.targetColumnId) || null;
      
      if (!targetColName) {
        for (const col of this.targetSchema.columns) {
          if (mapping.targetColumnId.includes(col.name) || col.id === mapping.targetColumnId) {
            targetColName = col.name;
            break;
          }
        }
      }

      if (sourceColName && targetColName) {
        resolvedMappings.push({ sourceColName, targetColName, transformation: mapping.transformation });
      }
    }

    // OPTIMIZATION: Get row keys once from first row
    const sampleRowKeys = data.length > 0 ? Object.keys(data[0]) : [];
    
    // OPTIMIZATION: Pre-build key lookup for case-insensitive matching
    const keyLookup = new Map<string, string>();
    for (const key of sampleRowKeys) {
      keyLookup.set(key.toLowerCase(), key);
      keyLookup.set(key.toLowerCase().replace(/[_\-\s]/g, ''), key);
    }

    // OPTIMIZATION: Pre-compute target column names
    const targetColNames = this.targetSchema.columns.map(c => c.name);

    // Now process data efficiently
    const result: Record<string, any>[] = new Array(data.length);
    
    for (let idx = 0; idx < data.length; idx++) {
      const row = data[idx];
      const outputRow: Record<string, any> = {
        _row_id: idx + 1,
        _source: row._source_table || 'merged'
      };

      // Initialize all target columns to null
      for (const colName of targetColNames) {
        outputRow[colName] = null;
      }

      // Apply pre-resolved mappings
      for (const mapping of resolvedMappings) {
        let value = row[mapping.sourceColName];

        // Try case-insensitive lookup if not found
        if (value === undefined || value === null) {
          const matchingKey = keyLookup.get(mapping.sourceColName.toLowerCase()) ||
                             keyLookup.get(mapping.sourceColName.toLowerCase().replace(/[_\-\s]/g, ''));
          if (matchingKey) {
            value = row[matchingKey];
          }
        }

        // Apply transformation if needed (with null check)
        if (mapping.transformation && mapping.transformation.type === 'unit_conversion' && mapping.transformation.expression) {
          value = this.applyUnitConversion(value, mapping.transformation.expression);
        }

        outputRow[mapping.targetColName] = value;
      }

      // FALLBACK: Direct column name matching for unmatched columns
      for (const srcKey of sampleRowKeys) {
        if (srcKey.startsWith('_')) continue;
        
        const normalizedSrc = srcKey.toLowerCase().replace(/[_\-\s]/g, '');
        for (const targetCol of this.targetSchema.columns) {
          const normalizedTarget = targetCol.name.toLowerCase().replace(/[_\-\s]/g, '');
          if ((targetCol.name.toLowerCase() === srcKey.toLowerCase() || normalizedTarget === normalizedSrc) &&
              (outputRow[targetCol.name] === null || outputRow[targetCol.name] === undefined)) {
            outputRow[targetCol.name] = row[srcKey];
          }
        }
      }

      result[idx] = outputRow;
    }

    console.log(`[Pipeline] Mappings applied in ${Date.now() - startTime}ms`);
    return result;
  }

  private applyUnitConversion(value: any, expression: string): any {
    const num = parseFloat(value);
    if (isNaN(num)) return value;

    const expr = expression.toLowerCase();
    if (expr.includes('bara') && expr.includes('psia')) return num * 14.5038;
    if (expr.includes('m3') && expr.includes('stb')) return num * 6.28981;
    if (expr.includes('celsius') || expr.includes('c_to_f')) return (num * 9 / 5) + 32;
    if (expr.includes('m') && expr.includes('ft')) return num * 3.28084;

    return value;
  }

  private applyCleaningRules(data: Record<string, any>[], options: PipelineOptions): Record<string, any>[] {
    // OPTIMIZATION: Avoid creating copies, work in place
    const startTime = Date.now();
    console.log(`[Pipeline] Starting cleaning on ${data.length} rows...`);
    
    // 1. Fill nulls - OPTIMIZED: Pre-calculate means once
    if (options.fillNulls !== 'none') {
      const numericCols = this.targetSchema?.columns
        .filter(c => c.type === DataType.NUMBER)
        .map(c => c.name) || [];

      // OPTIMIZATION: Pre-calculate all means ONCE
      const meanCache = new Map<string, number>();
      if (options.fillNulls === 'mean') {
        for (const col of numericCols) {
          meanCache.set(col, this.calculateMean(data, col));
        }
      }

      // OPTIMIZATION: Single pass through data
      let nullsFilled = 0;
      for (const row of data) {
        for (const col of numericCols) {
          if (row[col] === null || row[col] === undefined || row[col] === '') {
            switch (options.fillNulls) {
              case 'zero': row[col] = 0; break;
              case 'mean': row[col] = meanCache.get(col) || 0; break;
              case 'forward': row[col] = 0; break;
            }
            nullsFilled++;
          }
        }
      }

      if (nullsFilled > 0) {
        this.report.cleaningActions.push({
          column: 'numeric columns',
          action: `Fill nulls with ${options.fillNulls}`,
          before: 'null',
          after: options.fillNulls === 'zero' ? '0' : 'calculated',
          rowsAffected: nullsFilled
        });
      }
    }

    // 2. Deduplicate - return filtered array if needed
    let cleaned = data;
    if (options.deduplicateBy && options.deduplicateBy.length > 0) {
      const seen = new Set<string>();
      const before = data.length;

      cleaned = data.filter(row => {
        const key = options.deduplicateBy!.map(col => row[col]).join('|');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      const removed = before - cleaned.length;
      if (removed > 0) {
        this.report.cleaningActions.push({
          column: options.deduplicateBy.join(', '),
          action: 'Deduplicate',
          before: `${before} rows`,
          after: `${cleaned.length} rows`,
          rowsAffected: removed
        });
      }
    }

    // 3. Type coercion - OPTIMIZED: Single pass, in-place modification
    if (this.targetSchema) {
      for (const row of cleaned) {
        for (const col of this.targetSchema.columns) {
          const val = row[col.name];
          if (val === null || val === undefined) continue;

          switch (col.type) {
            case DataType.NUMBER:
              const num = parseFloat(val);
              row[col.name] = isNaN(num) ? null : num;
              break;
            case DataType.DATE:
              // OPTIMIZATION: Only parse if it looks like a date string
              if (typeof val === 'string' && val.length > 0) {
                const date = new Date(val);
                row[col.name] = isNaN(date.getTime()) ? val : date.toISOString().split('T')[0];
              }
              break;
            case DataType.BOOLEAN:
              row[col.name] = ['true', '1', 'yes', 'y'].includes(String(val).toLowerCase());
              break;
          }
        }
      }
    }

    console.log(`[Pipeline] Cleaning complete in ${Date.now() - startTime}ms`);
    return cleaned;
  }

  private calculateMean(data: Record<string, any>[], col: string): number {
    // OPTIMIZATION: Use reduce with early termination for very large datasets
    let sum = 0;
    let count = 0;
    
    // OPTIMIZATION: Sample for very large datasets (>10000 rows)
    const sampleData = data.length > 10000 ? data.slice(0, 10000) : data;
    
    for (const row of sampleData) {
      const num = parseFloat(row[col]);
      if (!isNaN(num)) {
        sum += num;
        count++;
      }
    }
    return count > 0 ? sum / count : 0;
  }

  // ==========================================================================
  // STEP 5: CALCULATE QUALITY METRICS
  // ==========================================================================

  async calculateQualityMetrics(data: Record<string, any>[], targetSchema?: TableDef): Promise<QualityMetrics> {
    console.log('[Pipeline] calculateQualityMetrics called with:', {
      rowCount: data.length,
      hasTargetSchema: !!targetSchema,
      targetSchemaColumns: targetSchema?.columns.length || 0,
      sampleRow: data.length > 0 ? Object.keys(data[0]).slice(0, 5) : []
    });

    // Initialize with default values
    const metrics: QualityMetrics = {
      completeness: 0,
      validity: 0,
      duplicates: 0,
      nullsRemaining: 0
    };

    if (data.length === 0) {
      console.warn('[Pipeline] ⚠️ No data to calculate quality metrics!');
      this.report.qualityMetrics = metrics;
      return metrics;
    }
    
    // MEDIUM PRIORITY: Try Spark quality metrics for large datasets
    const schema = targetSchema || this.targetSchema;
    const columnsToCheck = schema 
      ? schema.columns 
      : Object.keys(data[0]).map(name => ({ name, type: DataType.TEXT }));
    
    const totalCells = data.length * columnsToCheck.length;
    if (totalCells > 50000) {
      console.log(`[Pipeline] Large dataset detected (${totalCells} cells), attempting Spark QUALITY METRICS...`);
      
      const sparkMetricsRequest: SparkQualityMetricsRequest = {
        data: data,
        target_columns: columnsToCheck.map(c => c.name)
      };
      
      try {
        const sparkResult = await calculateSparkQualityMetrics(sparkMetricsRequest);
        if (sparkResult && sparkResult.success) {
          console.log(`[Pipeline] ✅ Spark QUALITY METRICS succeeded in ${sparkResult.execution_time_ms}ms (${sparkResult.engine})`);
          const sparkMetrics = {
            completeness: sparkResult.metrics.completeness,
            validity: sparkResult.metrics.validity,
            duplicates: sparkResult.metrics.duplicates,
            nullsRemaining: sparkResult.metrics.nullsRemaining
          };
          this.report.qualityMetrics = sparkMetrics;
          return sparkMetrics;
        } else {
          console.log(`[Pipeline] Spark QUALITY METRICS not available, falling back to local processing`);
        }
      } catch (error) {
        console.warn(`[Pipeline] Spark QUALITY METRICS error, falling back to local:`, error);
      }
    }

    // Local processing fallback
    console.log('[Pipeline] Checking', columnsToCheck.length, 'columns across', data.length, 'rows');

    let nullCells = 0;
    let validCells = 0;
    let totalCellsProcessed = 0;

    columnsToCheck.forEach(col => {
      data.forEach(row => {
        totalCellsProcessed++;
        const val = row[col.name];

        if (val === null || val === undefined || val === '') {
          nullCells++;
        } else {
          // Check validity based on type
          switch (col.type) {
            case DataType.NUMBER:
              if (!isNaN(parseFloat(val))) validCells++;
              break;
            case DataType.DATE:
              if (!isNaN(new Date(val).getTime())) validCells++;
              break;
            default:
              validCells++;
          }
        }
      });
    });

    // Duplicates
    const seen = new Set<string>();
    let dupes = 0;
    data.forEach(row => {
      const key = JSON.stringify(row);
      if (seen.has(key)) dupes++;
      seen.add(key);
    });

    const completenessValue = totalCellsProcessed > 0 ? (totalCellsProcessed - nullCells) / totalCellsProcessed : 0;
    const validityValue = (totalCellsProcessed - nullCells) > 0 ? validCells / (totalCellsProcessed - nullCells) : 0;

    metrics.completeness = completenessValue;
    metrics.validity = validityValue;
    metrics.duplicates = dupes;
    metrics.nullsRemaining = nullCells;

    // Also update instance report
    this.report.qualityMetrics = metrics;

    console.log('[Pipeline] ✅ Quality Metrics Calculated:', {
      totalCells: totalCellsProcessed,
      nullCells,
      validCells,
      completeness: Math.round(completenessValue * 100) + '%',
      validity: Math.round(validityValue * 100) + '%',
      duplicates: dupes,
      nulls: nullCells
    });

    return metrics;
  }

  // ==========================================================================
  // MAIN ENTRY POINT
  // ==========================================================================

  async runPipeline(config: PipelineConfig, rawData: Map<string, any[][]>): Promise<PipelineResult> {
    const startTime = Date.now();
    this.report = this.initReport();

    try {
      console.log('[Pipeline] Starting autonomous pipeline...');

      // Step 1: Load and analyze
      await this.loadInputData(config.inputTables, rawData);
      this.setTargetSchema(config.targetSchema);

      // Step 2: Plan joins (now async - may use backend)
      const joinPlan = config.options.autoJoin ? await this.planJoins() : [];

      // Step 3: Plan mappings
      const mappings = config.options.autoMap ? await this.planMappings() : [];

      // Step 4: Execute merge (now async - may use backend)
      const data = await this.executeMerge(joinPlan, mappings, config.options);

      console.log(`[Pipeline] About to calculate quality metrics for ${data.length} rows`);

      // Step 5: Quality metrics
      await this.calculateQualityMetrics(data);

      // Calculate overall confidence
      const mappingConfidences = this.report.mappingDecisions.map(m => m.confidence);
      const joinConfidences = this.report.joinPlan.map(j => j.confidence);
      const allConfidences = [...mappingConfidences, ...joinConfidences];
      this.report.summary.overallConfidence = allConfidences.length > 0
        ? allConfidences.reduce((a, b) => a + b, 0) / allConfidences.length
        : 0;

      this.report.summary.executionTimeMs = Date.now() - startTime;

      console.log('[Pipeline] Complete!', {
        rows: data.length,
        confidence: Math.round(this.report.summary.overallConfidence * 100) + '%',
        warnings: this.report.warnings.length,
        errors: this.report.errors.length
      });

      return {
        success: this.report.errors.length === 0,
        data,
        columns: this.targetSchema?.columns.map(c => c.name) || [],
        report: this.report
      };

    } catch (error: any) {
      this.report.errors.push(error.message || 'Unknown pipeline error');
      this.report.summary.executionTimeMs = Date.now() - startTime;

      return {
        success: false,
        data: [],
        columns: [],
        report: this.report
      };
    }
  }
}

// Default instance
export const pipelineEngine = new PipelineEngine();

// Quick run function
export const runAutoPipeline = async (
  inputTables: TableDef[],
  targetSchema: TableDef,
  rawData: Map<string, any[][]>,
  options?: Partial<PipelineOptions>
): Promise<PipelineResult> => {
  const engine = new PipelineEngine();

  const defaultOptions: PipelineOptions = {
    autoJoin: true,
    autoMap: true,
    autoClean: true,
    fillNulls: 'none',
    deduplicateBy: null,
    dateFormat: 'YYYY-MM-DD'
  };

  return engine.runPipeline({
    inputTables,
    targetSchema,
    options: { ...defaultOptions, ...options }
  }, rawData);
};
