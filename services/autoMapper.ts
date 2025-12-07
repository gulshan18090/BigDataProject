/**
 * Auto Mapper Service
 * 
 * Optimized automatic schema mapping using multiple strategies:
 * 1. Exact alias matching (O(1) lookup)
 * 2. Fuzzy string matching (Levenshtein + Jaccard)
 * 3. Pattern-based matching (regex on sample values)
 * 4. Type compatibility scoring
 * 5. Statistical analysis (value distribution matching)
 * 6. AI-powered semantic matching (optional)
 * 
 * Designed for speed and accuracy without requiring user intervention.
 */

import { ColumnDef, Mapping, Transformation, DataType } from '../types';
import { schemaRegistry, ColumnMetadata } from './schemaRegistry';

// --- Configuration ---

export interface AutoMapConfig {
  useAliasMatching: boolean;      // O(1) exact alias lookup
  useFuzzyMatching: boolean;      // Levenshtein + Jaccard
  usePatternMatching: boolean;    // Regex on sample values
  useTypeScoring: boolean;        // Type compatibility
  useStatisticalMatching: boolean; // Value distribution analysis
  useAIMatching: boolean;         // Gemini semantic matching
  confidenceThreshold: number;    // Minimum confidence to accept (0-1)
  autoAcceptThreshold: number;    // Auto-confirm above this threshold
}

export const DEFAULT_CONFIG: AutoMapConfig = {
  useAliasMatching: true,
  useFuzzyMatching: true,
  usePatternMatching: true,
  useTypeScoring: true,
  useStatisticalMatching: true,
  useAIMatching: false,  // Disabled by default (requires API key)
  confidenceThreshold: 0.5,
  autoAcceptThreshold: 0.9
};

// --- Match Result ---

interface MatchCandidate {
  targetColumnId: string;
  targetColumnName: string;
  schemaId: string;
  confidence: number;
  matchType: 'EXACT_ALIAS' | 'FUZZY' | 'PATTERN' | 'TYPE' | 'STATISTICAL' | 'AI';
  reasons: string[];
  transformation?: Transformation;
}

// --- Utility Functions ---

const normalize = (str: string): string => {
  return str
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_\-\.]/g, ' ')
    .toLowerCase()
    .trim();
};

const tokenize = (str: string): string[] => {
  return normalize(str).split(/\s+/).filter(Boolean);
};

const levenshteinDistance = (a: string, b: string): number => {
  const matrix: number[][] = Array(b.length + 1).fill(null).map(() => Array(a.length + 1).fill(null));
  for (let i = 0; i <= b.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      const indicator = b[i - 1] === a[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + indicator
      );
    }
  }
  return matrix[b.length][a.length];
};

const levenshteinSimilarity = (a: string, b: string): number => {
  const na = normalize(a);
  const nb = normalize(b);
  if (na.length === 0 && nb.length === 0) return 1.0;
  if (na.length === 0 || nb.length === 0) return 0.0;
  const dist = levenshteinDistance(na, nb);
  return 1.0 - (dist / Math.max(na.length, nb.length));
};

const jaccardSimilarity = (a: string, b: string): number => {
  const t1 = new Set(tokenize(a));
  const t2 = new Set(tokenize(b));
  if (t1.size === 0 && t2.size === 0) return 1.0;
  if (t1.size === 0 || t2.size === 0) return 0.0;
  const intersection = new Set([...t1].filter(x => t2.has(x)));
  const union = new Set([...t1, ...t2]);
  return intersection.size / union.size;
};

const detectUnitFromName = (name: string): string | undefined => {
  const unitPatterns: Record<string, RegExp> = {
    // Removed oil-specific pressure detection; keep generic patterns only
    'psi': /psi/i,
    'bar': /bar$/i,
    'kpa': /kpa/i,
    'fahrenheit': /fahrenheit|_f$/i,
    'celsius': /celsius|_c$/i,
    'bpd': /bpd|bbl|barrel/i,
    'm3/day': /m3|cubic.*meter/i,
    'feet': /ft$|feet|_ft/i,
    'meters': /meter|_m$/i,
    'percent': /pct|percent|%/i
  };

  for (const [unit, pattern] of Object.entries(unitPatterns)) {
    if (pattern.test(name)) return unit;
  }
  return undefined;
};

// --- Matching Strategies ---

/**
 * Strategy 1: Exact Alias Matching (O(1) lookup)
 * Highest confidence when matched
 */
function matchByAlias(
  sourceCol: ColumnDef, 
  targetSchemaId: string
): MatchCandidate | null {
  const lookups = schemaRegistry.lookupByAlias(sourceCol.name);
  
  for (const lookup of lookups) {
    if (lookup.schemaId === targetSchemaId) {
      return {
        targetColumnId: `${targetSchemaId}_${lookup.columnName}`,
        targetColumnName: lookup.columnName,
        schemaId: targetSchemaId,
        confidence: 0.95,
        matchType: 'EXACT_ALIAS',
        reasons: [`Exact alias match: "${sourceCol.name}" → "${lookup.columnName}"`]
      };
    }
  }
  return null;
}

/**
 * Strategy 2: Fuzzy String Matching
 * Combines Levenshtein and Jaccard for robust name matching
 */
function matchByFuzzy(
  sourceCol: ColumnDef,
  targetSchemaId: string
): MatchCandidate | null {
  const schema = schemaRegistry.getSchema(targetSchemaId);
  if (!schema) return null;

  let bestMatch: { columnName: string; score: number } | null = null;

  for (const [columnName, metadata] of Object.entries(schema.columns)) {
    // Check against column name and all aliases
    const namesToCheck = [columnName, ...(metadata.aliases || [])];
    
    for (const name of namesToCheck) {
      const lev = levenshteinSimilarity(sourceCol.name, name);
      const jac = jaccardSimilarity(sourceCol.name, name);
      const score = (lev * 0.6) + (jac * 0.4);
      
      if (!bestMatch || score > bestMatch.score) {
        bestMatch = { columnName, score };
      }
    }
  }

  if (bestMatch && bestMatch.score >= 0.6) {
    return {
      targetColumnId: `${targetSchemaId}_${bestMatch.columnName}`,
      targetColumnName: bestMatch.columnName,
      schemaId: targetSchemaId,
      confidence: bestMatch.score * 0.9,
      matchType: 'FUZZY',
      reasons: [`Fuzzy match: ${Math.round(bestMatch.score * 100)}% similarity`]
    };
  }
  return null;
}

/**
 * Strategy 3: Pattern Matching on Sample Values
 * Uses regex patterns defined in schema to match sample data
 */
function matchByPattern(
  sourceCol: ColumnDef,
  targetSchemaId: string
): MatchCandidate | null {
  if (!sourceCol.sampleValues || sourceCol.sampleValues.length === 0) return null;

  for (const sample of sourceCol.sampleValues) {
    const matches = schemaRegistry.lookupByPattern(sample);
    const schemaMatch = matches.find(m => m.schemaId === targetSchemaId);
    
    if (schemaMatch) {
      return {
        targetColumnId: `${targetSchemaId}_${schemaMatch.columnName}`,
        targetColumnName: schemaMatch.columnName,
        schemaId: targetSchemaId,
        confidence: 0.85,
        matchType: 'PATTERN',
        reasons: [`Sample value "${sample}" matches pattern for ${schemaMatch.columnName}`]
      };
    }
  }
  return null;
}

/**
 * Strategy 4: Type Compatibility Scoring
 * Validates data type compatibility and boosts/penalizes scores
 */
function scoreTypeCompatibility(sourceType: DataType, targetMeta: ColumnMetadata): number {
  const targetType = targetMeta.type.toUpperCase() as DataType;
  
  if (sourceType === targetType) return 1.0;
  
  // Compatible conversions
  if (sourceType === DataType.NUMBER && targetType === DataType.STRING) return 0.7;
  if (sourceType === DataType.STRING && targetType === DataType.NUMBER) return 0.5;
  if (sourceType === DataType.STRING && targetType === DataType.DATE) return 0.6;
  
  return 0.3; // Incompatible types
}

/**
 * Strategy 5: Statistical Value Distribution Analysis
 * Matches based on value range, format patterns, and distribution
 */
function matchByStatistics(
  sourceCol: ColumnDef,
  targetSchemaId: string
): MatchCandidate | null {
  const schema = schemaRegistry.getSchema(targetSchemaId);
  if (!schema || !sourceCol.sampleValues || sourceCol.sampleValues.length === 0) return null;

  // Analyze source values
  const numericValues = sourceCol.sampleValues
    .map(v => parseFloat(String(v)))
    .filter(v => !isNaN(v));

  if (numericValues.length === 0) return null;

  const min = Math.min(...numericValues);
  const max = Math.max(...numericValues);

  let bestMatch: { columnName: string; score: number } | null = null;

  for (const [columnName, metadata] of Object.entries(schema.columns)) {
    if (!metadata.range) continue;

    // Check if source values fall within expected range
    const inRange = min >= metadata.range.min && max <= metadata.range.max;
    
    if (inRange) {
      // Calculate range coverage score
      const targetSpan = metadata.range.max - metadata.range.min;
      const sourceSpan = max - min;
      const coverageScore = Math.min(sourceSpan / targetSpan, 1.0);
      
      // Higher score if range utilization is reasonable (5-80%)
      const utilizationScore = (coverageScore >= 0.05 && coverageScore <= 0.8) ? 0.8 : 0.5;
      
      const score = utilizationScore;
      
      if (!bestMatch || score > bestMatch.score) {
        bestMatch = { columnName, score };
      }
    }
  }

  if (bestMatch && bestMatch.score >= 0.5) {
    return {
      targetColumnId: `${targetSchemaId}_${bestMatch.columnName}`,
      targetColumnName: bestMatch.columnName,
      schemaId: targetSchemaId,
      confidence: bestMatch.score * 0.7,
      matchType: 'STATISTICAL',
      reasons: [`Value range [${min.toFixed(1)}, ${max.toFixed(1)}] fits ${bestMatch.columnName}`]
    };
  }
  return null;
}

/**
 * Detect and generate unit conversion transformation
 */
function detectUnitConversion(
  sourceCol: ColumnDef,
  targetSchemaId: string,
  targetColumnName: string
): Transformation | undefined {
  const detectedUnit = detectUnitFromName(sourceCol.name);
  if (!detectedUnit) return undefined;

  const conversion = schemaRegistry.getUnitConversion(targetSchemaId, targetColumnName, detectedUnit);
  if (!conversion) return undefined;

  return {
    type: 'unit_conversion',
    expression: conversion.formula,
    description: `Convert from ${detectedUnit}: ${conversion.formula}`
  };
}

// --- Main Auto Mapper ---

export class AutoMapper {
  private config: AutoMapConfig;

  constructor(config: Partial<AutoMapConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Map a single source column to the best target column
   */
  mapColumn(sourceCol: ColumnDef, targetSchemaId: string): MatchCandidate | null {
    const candidates: MatchCandidate[] = [];

    // Strategy 1: Exact alias (highest priority)
    if (this.config.useAliasMatching) {
      const aliasMatch = matchByAlias(sourceCol, targetSchemaId);
      if (aliasMatch) candidates.push(aliasMatch);
    }

    // Strategy 2: Fuzzy matching
    if (this.config.useFuzzyMatching) {
      const fuzzyMatch = matchByFuzzy(sourceCol, targetSchemaId);
      if (fuzzyMatch) candidates.push(fuzzyMatch);
    }

    // Strategy 3: Pattern matching
    if (this.config.usePatternMatching) {
      const patternMatch = matchByPattern(sourceCol, targetSchemaId);
      if (patternMatch) candidates.push(patternMatch);
    }

    // Strategy 4: Statistical matching
    if (this.config.useStatisticalMatching) {
      const statMatch = matchByStatistics(sourceCol, targetSchemaId);
      if (statMatch) candidates.push(statMatch);
    }

    if (candidates.length === 0) return null;

    // Score aggregation with type compatibility boost
    const schema = schemaRegistry.getSchema(targetSchemaId);
    if (!schema) return candidates[0];

    // Group by target column and aggregate scores
    const scoreByTarget = new Map<string, { candidate: MatchCandidate; totalScore: number; matchCount: number }>();

    for (const candidate of candidates) {
      const key = candidate.targetColumnId;
      const existing = scoreByTarget.get(key);
      
      // Apply type compatibility modifier
      const meta = schema.columns[candidate.targetColumnName];
      const typeScore = meta ? scoreTypeCompatibility(sourceCol.type, meta) : 1.0;
      const adjustedScore = candidate.confidence * typeScore;

      if (existing) {
        existing.totalScore += adjustedScore;
        existing.matchCount++;
        existing.candidate.reasons.push(...candidate.reasons);
      } else {
        scoreByTarget.set(key, {
          candidate: { ...candidate, confidence: adjustedScore },
          totalScore: adjustedScore,
          matchCount: 1
        });
      }
    }

    // Find best match with consensus bonus
    let best: { candidate: MatchCandidate; score: number } | null = null;

    for (const { candidate, totalScore, matchCount } of scoreByTarget.values()) {
      // Consensus bonus: multiple strategies agreeing
      const consensusBonus = matchCount > 1 ? 0.1 * (matchCount - 1) : 0;
      const finalScore = Math.min((totalScore / matchCount) + consensusBonus, 0.99);
      
      if (!best || finalScore > best.score) {
        candidate.confidence = finalScore;
        best = { candidate, score: finalScore };
      }
    }

    if (!best || best.score < this.config.confidenceThreshold) return null;

    // Detect unit conversion if needed
    const transformation = detectUnitConversion(sourceCol, targetSchemaId, best.candidate.targetColumnName);
    if (transformation) {
      best.candidate.transformation = transformation;
      best.candidate.reasons.push(transformation.description || 'Unit conversion applied');
    }

    return best.candidate;
  }

  /**
   * Map all source columns to target schema
   * Returns array of mappings with confidence scores
   */
  mapAllColumns(sourceColumns: ColumnDef[], targetSchemaId: string): Mapping[] {
    const mappings: Mapping[] = [];
    const usedTargets = new Set<string>();

    // Sort by potential match quality (columns with more data first)
    const sortedCols = [...sourceColumns].sort((a, b) => 
      (b.sampleValues?.length || 0) - (a.sampleValues?.length || 0)
    );

    for (const sourceCol of sortedCols) {
      const match = this.mapColumn(sourceCol, targetSchemaId);
      
      if (match && !usedTargets.has(match.targetColumnId)) {
        usedTargets.add(match.targetColumnId);
        
        mappings.push({
          id: `auto_${sourceCol.id}_${match.targetColumnId}`,
          sourceColumnId: sourceCol.id,
          targetColumnId: match.targetColumnId,
          transformation: match.transformation || { type: 'direct' },
          confidence: match.confidence,
          isConfirmed: match.confidence >= this.config.autoAcceptThreshold,
          algorithm: match.matchType === 'EXACT_ALIAS' ? 'VALENTINA' : 
                     match.matchType === 'FUZZY' ? 'COMA' :
                     match.matchType === 'PATTERN' ? 'DUMAS' :
                     match.matchType === 'STATISTICAL' ? 'EMBDI' : 'USER',
          reasons: match.reasons
        });
      }
    }

    return mappings;
  }

  /**
   * Auto-detect best matching schema for source columns
   */
  detectBestSchema(sourceColumns: ColumnDef[]): { schemaId: string; score: number; matchCount: number } | null {
    const schemaIds = schemaRegistry.getSchemaIds();
    let bestSchema: { schemaId: string; score: number; matchCount: number } | null = null;

    for (const schemaId of schemaIds) {
      const mappings = this.mapAllColumns(sourceColumns, schemaId);
      const avgScore = mappings.length > 0 
        ? mappings.reduce((sum, m) => sum + m.confidence, 0) / mappings.length 
        : 0;
      
      // Prefer schemas with more matches AND higher confidence
      const combinedScore = avgScore * (mappings.length / sourceColumns.length);

      if (!bestSchema || combinedScore > bestSchema.score) {
        bestSchema = { schemaId, score: combinedScore, matchCount: mappings.length };
      }
    }

    return bestSchema;
  }
}

// Default instance
export const autoMapper = new AutoMapper();

/**
 * Quick auto-map function for direct use
 */
export const runAutoMapping = (
  sourceColumns: ColumnDef[], 
  targetSchemaId: string,
  config?: Partial<AutoMapConfig>
): Mapping[] => {
  const mapper = config ? new AutoMapper(config) : autoMapper;
  return mapper.mapAllColumns(sourceColumns, targetSchemaId);
};

/**
 * Auto-detect schema and map
 */
export const autoDetectAndMap = (
  sourceColumns: ColumnDef[],
  config?: Partial<AutoMapConfig>
): { schemaId: string; mappings: Mapping[] } | null => {
  const mapper = config ? new AutoMapper(config) : autoMapper;
  const detected = mapper.detectBestSchema(sourceColumns);
  
  if (!detected) return null;
  
  return {
    schemaId: detected.schemaId,
    mappings: mapper.mapAllColumns(sourceColumns, detected.schemaId)
  };
};
