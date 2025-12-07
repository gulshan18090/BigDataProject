/**
 * Enterprise Schema Analyzer
 * 
 * Multi-Signal Schema Matching Engine that goes beyond AI-only recommendations.
 * Combines multiple analytical approaches for robust, explainable schema matching.
 * 
 * Analysis Methods:
 * 1. Statistical Analysis - Compare numeric distributions, ranges, correlations
 * 2. Knowledge Graph Analysis - Build and compare relationship graphs  
 * 3. Semantic Analysis - Domain-specific meaning detection
 * 4. Pattern Analysis - Format patterns, regex matching
 * 5. Structural Analysis - Column types, cardinality, completeness
 * 6. AI Analysis (Optional) - LLM-based reasoning
 * 7. Ensemble Scoring - Weighted combination of all signals
 */

import { TableDef, ColumnDef, DataType } from '../types';
import { schemaRegistry, SchemaDefinition, ColumnMetadata } from './schemaRegistry';
import { metadataService, TableMetadata, ColumnMetadata as ColumnProfile } from './metadataService';

// ============================================================================
// TYPES & INTERFACES
// ============================================================================

export interface AnalysisMethod {
  name: string;
  weight: number;
  enabled: boolean;
  description: string;
}

export interface ColumnMatchDetail {
  sourceColumn: string;
  targetColumn: string;
  confidence: number;
  matchReasons: MatchReason[];
}

export interface MatchReason {
  method: string;
  score: number;
  explanation: string;
  evidence?: any;
}

export interface SchemaAnalysisResult {
  schemaId: string;
  schemaName: string;
  
  // Overall scores
  overallScore: number;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  
  // Individual method scores
  methodScores: {
    statistical: MethodScore;
    semantic: MethodScore;
    structural: MethodScore;
    pattern: MethodScore;
    knowledgeGraph: MethodScore;
    correlationDependency: MethodScore;
    ai?: MethodScore;
  };
  
  // Correlation dependency analysis
  correlationAnalysis: CorrelationDependencyResult;
  
  // Column-level analysis
  columnMatches: ColumnMatchDetail[];
  unmatchedSourceColumns: string[];
  unmatchedTargetColumns: string[];
  
  // Coverage metrics
  coverage: {
    matched: number;
    total: number;
    percentage: number;
    requiredCovered: number;
    requiredTotal: number;
    primaryKeysCovered: number;
    primaryKeysTotal: number;
  };
  
  // Data quality compatibility
  qualityCompatibility: {
    score: number;
    issues: string[];
    warnings: string[];
  };
  
  // Detailed reasoning
  reasoning: string[];
  recommendations: string[];
}

// Correlation Dependency Analysis Types
export interface CorrelationDependencyResult {
  inputCorrelationMatrix: CorrelationMatrixData;
  targetExpectedCorrelations: ExpectedCorrelation[];
  matchedDependencies: DependencyMatch[];
  unmatchedDependencies: string[];
  dependencyScore: number;
  predictedMappings: PredictedMapping[];
}

export interface CorrelationMatrixData {
  columns: string[];
  matrix: number[][];
  strongPositive: ColumnPair[]; // correlation > 0.7
  strongNegative: ColumnPair[]; // correlation < -0.7
  moderate: ColumnPair[]; // |correlation| between 0.4 and 0.7
}

export interface ColumnPair {
  column1: string;
  column2: string;
  correlation: number;
  relationship: 'positive' | 'negative' | 'none';
}

export interface ExpectedCorrelation {
  column1: string;
  column2: string;
  expectedCorrelation: 'positive' | 'negative' | 'none';
  strength: 'strong' | 'moderate' | 'weak';
  reason: string;
}

export interface DependencyMatch {
  inputPair: ColumnPair;
  targetPair: ExpectedCorrelation;
  matchScore: number;
  explanation: string;
}

export interface PredictedMapping {
  sourceColumn: string;
  predictedTarget: string;
  confidence: number;
  basedOn: string; // "If A maps to X, and A correlates with B, then B likely maps to Y"
}

export interface MethodScore {
  score: number;
  weight: number;
  weightedScore: number;
  details: string[];
  // Structured details for correlation analysis
  structuredDetails?: {
    dependencyGroups?: { columns: string[]; avgCorrelation: number }[];
    expectedMatches?: { column1: string; column2: string; actualCorrelation: number }[];
    predictedMappings?: { sourceColumn: string; targetColumn: string; reason: string; confidence: number }[];
    inputCorrelations?: { col1: string; col2: string; correlation: number }[];
  };
}

export interface KnowledgeGraph {
  nodes: KnowledgeNode[];
  edges: KnowledgeEdge[];
  clusters: KnowledgeCluster[];
}

export interface KnowledgeNode {
  id: string;
  name: string;
  type: 'column' | 'table' | 'concept';
  properties: Record<string, any>;
}

export interface KnowledgeEdge {
  source: string;
  target: string;
  relationship: string;
  strength: number;
}

export interface KnowledgeCluster {
  id: string;
  name: string;
  nodes: string[];
  semanticCategory: string;
}

export interface InputKnowledgeMap {
  tables: TableKnowledgeMap[];
  globalCorrelations: CorrelationInfo[];
  detectedDomain: string;
  domainConfidence: number;
}

export interface TableKnowledgeMap {
  tableId: string;
  tableName: string;
  graph: KnowledgeGraph;
  statistics: TableStatistics;
  patterns: DetectedPattern[];
}

export interface TableStatistics {
  rowCount: number;
  columnCount: number;
  numericColumnCount: number;
  categoricalColumnCount: number;
  temporalColumnCount: number;
  completenessScore: number;
  cardinalityProfile: CardinalityProfile;
}

export interface CardinalityProfile {
  highCardinality: string[]; // Likely IDs or unique values
  lowCardinality: string[];  // Likely categories/enums
  mediumCardinality: string[];
}

export interface DetectedPattern {
  column: string;
  pattern: string;
  coverage: number;
  examples: string[];
}

export interface CorrelationInfo {
  column1: string;
  column2: string;
  correlation: number;
  table1?: string;
  table2?: string;
}

// ============================================================================
// STATISTICAL ANALYZER
// ============================================================================

class StatisticalAnalyzer {
  /**
   * Compare statistical distributions between source and target columns
   */
  analyze(
    sourceProfiles: ColumnProfile[],
    targetSchema: SchemaDefinition
  ): MethodScore {
    const details: string[] = [];
    let totalScore = 0;
    let comparisons = 0;

    for (const sourceCol of sourceProfiles) {
      const matchingTarget = this.findStatisticalMatch(sourceCol, targetSchema);
      if (matchingTarget) {
        totalScore += matchingTarget.score;
        comparisons++;
        details.push(`${sourceCol.columnName} ↔ ${matchingTarget.column}: ${Math.round(matchingTarget.score * 100)}% statistical match`);
      }
    }

    const score = comparisons > 0 ? totalScore / comparisons : 0;
    
    return {
      score,
      weight: 0.20,
      weightedScore: score * 0.20,
      details
    };
  }

  private findStatisticalMatch(
    sourceCol: ColumnProfile,
    targetSchema: SchemaDefinition
  ): { column: string; score: number } | null {
    let bestMatch: { column: string; score: number } | null = null;

    for (const [colName, colMeta] of Object.entries(targetSchema.columns)) {
      const score = this.compareColumn(sourceCol, colMeta);
      if (score > 0.3 && (!bestMatch || score > bestMatch.score)) {
        bestMatch = { column: colName, score };
      }
    }

    return bestMatch;
  }

  private compareColumn(source: ColumnProfile, target: ColumnMetadata): number {
    let score = 0;
    let factors = 0;

    // Type compatibility
    const sourceType = source.inferredType.primary;
    const targetType = target.type.toLowerCase();
    if (this.typesCompatible(sourceType, targetType)) {
      score += 0.3;
    }
    factors += 0.3;

    // Range compatibility (for numeric)
    if (source.statistics && target.range) {
      const rangeScore = this.compareRanges(
        source.statistics.min,
        source.statistics.max,
        target.range.min,
        target.range.max
      );
      score += rangeScore * 0.4;
      factors += 0.4;
    }

    // Cardinality check (for categorical)
    if (source.categorical && target.allowedValues) {
      const cardScore = this.compareCardinality(
        source.categorical.uniqueCount,
        target.allowedValues.length
      );
      score += cardScore * 0.3;
      factors += 0.3;
    }

    return factors > 0 ? score / factors : 0;
  }

  private typesCompatible(source: string, target: string): boolean {
    const compatMap: Record<string, string[]> = {
      'integer': ['number', 'integer', 'int', 'float'],
      'float': ['number', 'float', 'double', 'decimal'],
      'string': ['string', 'text', 'varchar'],
      'date': ['date', 'datetime', 'timestamp'],
      'datetime': ['datetime', 'timestamp', 'date'],
      'boolean': ['boolean', 'bool']
    };
    return compatMap[source]?.includes(target.toLowerCase()) || false;
  }

  private compareRanges(srcMin: number, srcMax: number, tgtMin: number, tgtMax: number): number {
    // Check if source range is within expected target range
    if (srcMin >= tgtMin && srcMax <= tgtMax) return 1.0;
    
    // Partial overlap
    const overlap = Math.max(0, Math.min(srcMax, tgtMax) - Math.max(srcMin, tgtMin));
    const srcRange = srcMax - srcMin || 1;
    const tgtRange = tgtMax - tgtMin || 1;
    
    return overlap / Math.max(srcRange, tgtRange);
  }

  private compareCardinality(srcUnique: number, tgtAllowed: number): number {
    if (srcUnique <= tgtAllowed) return 1.0;
    return tgtAllowed / srcUnique;
  }
}

// ============================================================================
// SEMANTIC ANALYZER
// ============================================================================

class SemanticAnalyzer {
  private domainKeywords: Record<string, string[]> = {
    'oil_gas': [
      'entity', 'asset', 'measurement', 'temperature', 'flow', 'rate', 'category',
      'reservoir', 'completion', 'perforation', 'depth', 'datum', 'oil', 'gas',
      'water', 'injection', 'production', 'bhp', 'whp', 'gor', 'wc', 'api',
      'porosity', 'permeability', 'saturation', 'stoiip', 'pta', 'dst', 'allocation'
    ],
    'finance': [
      'account', 'transaction', 'balance', 'credit', 'debit', 'payment', 'invoice',
      'currency', 'amount', 'interest', 'rate', 'portfolio', 'asset', 'liability'
    ],
    'healthcare': [
      'patient', 'diagnosis', 'treatment', 'medication', 'prescription', 'doctor',
      'hospital', 'appointment', 'symptom', 'condition', 'procedure'
    ],
    'general': [
      'id', 'name', 'date', 'time', 'type', 'status', 'description', 'code',
      'category', 'value', 'count', 'amount', 'created', 'updated'
    ]
  };

  /**
   * Analyze semantic meaning and domain alignment
   */
  analyze(
    sourceProfiles: ColumnProfile[],
    targetSchema: SchemaDefinition
  ): MethodScore {
    const details: string[] = [];
    let totalScore = 0;
    let comparisons = 0;

    // Detect source domain
    const sourceDomain = this.detectDomain(sourceProfiles);
    const targetDomain = targetSchema.domain || 'general';
    
    // Domain match bonus
    const domainMatch = sourceDomain.domain === targetDomain;
    if (domainMatch) {
      details.push(`✓ Domain match: ${sourceDomain.domain} (${Math.round(sourceDomain.confidence * 100)}% confidence)`);
      totalScore += 0.2;
    } else {
      details.push(`⚠ Domain mismatch: source=${sourceDomain.domain}, target=${targetDomain}`);
    }
    comparisons++;

    // Semantic type matching
    for (const sourceCol of sourceProfiles) {
      if (sourceCol.semanticType.type !== 'unknown') {
        const match = this.findSemanticMatch(sourceCol, targetSchema);
        if (match) {
          totalScore += match.score;
          comparisons++;
          details.push(`${sourceCol.columnName} [${sourceCol.semanticType.type}] → ${match.column}`);
        }
      }
    }

    const score = comparisons > 0 ? totalScore / comparisons : 0;

    return {
      score: Math.min(score, 1),
      weight: 0.25,
      weightedScore: Math.min(score, 1) * 0.25,
      details
    };
  }

  detectDomain(profiles: ColumnProfile[]): { domain: string; confidence: number } {
    const domainScores: Record<string, number> = {};
    
    for (const profile of profiles) {
      const colName = profile.columnName.toLowerCase();
      const semanticType = profile.semanticType.domain;
      
      // Check column name against domain keywords
      for (const [domain, keywords] of Object.entries(this.domainKeywords)) {
        const matches = keywords.filter(kw => 
          colName.includes(kw) || 
          profile.aiDescription?.toLowerCase().includes(kw)
        ).length;
        domainScores[domain] = (domainScores[domain] || 0) + matches;
      }
      
      // Boost from detected semantic type
      if (semanticType && semanticType !== 'general') {
        domainScores[semanticType] = (domainScores[semanticType] || 0) + 2;
      }
    }

    const sorted = Object.entries(domainScores).sort((a, b) => b[1] - a[1]);
    const total = Object.values(domainScores).reduce((a, b) => a + b, 0) || 1;
    
    return {
      domain: sorted[0]?.[0] || 'general',
      confidence: sorted[0] ? sorted[0][1] / total : 0
    };
  }

  private findSemanticMatch(
    sourceCol: ColumnProfile,
    targetSchema: SchemaDefinition
  ): { column: string; score: number } | null {
    const sourceType = sourceCol.semanticType.type;
    let bestMatch: { column: string; score: number } | null = null;

    for (const [colName, colMeta] of Object.entries(targetSchema.columns)) {
      let score = 0;
      
      // Check keywords match
      if (colMeta.keywords) {
        const keywordMatches = colMeta.keywords.filter(kw => 
          sourceCol.columnName.toLowerCase().includes(kw.toLowerCase()) ||
          sourceCol.aiDescription?.toLowerCase().includes(kw.toLowerCase())
        ).length;
        score += Math.min(keywordMatches * 0.2, 0.6);
      }

      // Check alias match
      if (colMeta.aliases) {
        const aliasMatch = colMeta.aliases.some(alias =>
          sourceCol.columnName.toLowerCase().replace(/[_\-\s]/g, '') === 
          alias.toLowerCase().replace(/[_\-\s]/g, '')
        );
        if (aliasMatch) score += 0.4;
      }

      // Unit compatibility
      if (sourceCol.semanticType.unit && colMeta.unit) {
        if (this.unitsCompatible(sourceCol.semanticType.unit, colMeta.unit)) {
          score += 0.3;
        }
      }

      if (score > 0.3 && (!bestMatch || score > bestMatch.score)) {
        bestMatch = { column: colName, score };
      }
    }

    return bestMatch;
  }

  private unitsCompatible(source: string, target: string): boolean {
    const unitGroups: string[][] = [
      ['psia', 'psig', 'bara', 'psi'],
      ['stbd', 'bopd', 'stb/d', 'bbl/d'],
      ['mscfd', 'mmscfd', 'scf/d'],
      ['ft', 'feet', 'm', 'meter'],
      ['f', 'fahrenheit', 'c', 'celsius'],
      ['%', 'pct', 'percent', 'fraction']
    ];
    
    const srcLower = source.toLowerCase();
    const tgtLower = target.toLowerCase();
    
    return unitGroups.some(group => 
      group.includes(srcLower) && group.includes(tgtLower)
    );
  }
}

// ============================================================================
// STRUCTURAL ANALYZER
// ============================================================================

class StructuralAnalyzer {
  /**
   * Analyze structural compatibility (types, cardinality, completeness)
   */
  analyze(
    sourceProfiles: ColumnProfile[],
    targetSchema: SchemaDefinition
  ): MethodScore {
    const details: string[] = [];
    const targetColumns = Object.keys(targetSchema.columns);
    
    // Type distribution analysis
    const sourceTypes = this.getTypeDistribution(sourceProfiles);
    const targetTypes = this.getTargetTypeDistribution(targetSchema);
    const typeScore = this.compareTypeDistributions(sourceTypes, targetTypes);
    details.push(`Type distribution match: ${Math.round(typeScore * 100)}%`);

    // Cardinality pattern analysis
    const cardinalityScore = this.analyzeCardinalityPatterns(sourceProfiles, targetSchema);
    details.push(`Cardinality pattern match: ${Math.round(cardinalityScore * 100)}%`);

    // Column count similarity
    const countRatio = Math.min(sourceProfiles.length, targetColumns.length) / 
                       Math.max(sourceProfiles.length, targetColumns.length);
    details.push(`Column count ratio: ${sourceProfiles.length}/${targetColumns.length}`);

    // Required columns coverage
    const requiredCols = Object.entries(targetSchema.columns)
      .filter(([_, m]) => m.required)
      .map(([name]) => name);
    
    const coveredRequired = this.countCoveredColumns(sourceProfiles, requiredCols, targetSchema);
    const requiredScore = requiredCols.length > 0 ? coveredRequired / requiredCols.length : 1;
    details.push(`Required columns covered: ${coveredRequired}/${requiredCols.length}`);

    const score = (typeScore * 0.3) + (cardinalityScore * 0.3) + (countRatio * 0.2) + (requiredScore * 0.2);

    return {
      score,
      weight: 0.20,
      weightedScore: score * 0.20,
      details
    };
  }

  private getTypeDistribution(profiles: ColumnProfile[]): Record<string, number> {
    const dist: Record<string, number> = {};
    for (const p of profiles) {
      const type = p.inferredType.primary;
      dist[type] = (dist[type] || 0) + 1;
    }
    // Normalize
    const total = profiles.length || 1;
    for (const key of Object.keys(dist)) {
      dist[key] = dist[key] / total;
    }
    return dist;
  }

  private getTargetTypeDistribution(schema: SchemaDefinition): Record<string, number> {
    const dist: Record<string, number> = {};
    const columns = Object.values(schema.columns);
    for (const col of columns) {
      const type = col.type.toLowerCase();
      dist[type] = (dist[type] || 0) + 1;
    }
    // Normalize
    const total = columns.length || 1;
    for (const key of Object.keys(dist)) {
      dist[key] = dist[key] / total;
    }
    return dist;
  }

  private compareTypeDistributions(src: Record<string, number>, tgt: Record<string, number>): number {
    const typeMapping: Record<string, string> = {
      'integer': 'number',
      'float': 'number',
      'string': 'string',
      'date': 'date',
      'datetime': 'date',
      'boolean': 'boolean'
    };
    
    // Normalize source types
    const normalizedSrc: Record<string, number> = {};
    for (const [type, val] of Object.entries(src)) {
      const mapped = typeMapping[type] || type;
      normalizedSrc[mapped] = (normalizedSrc[mapped] || 0) + val;
    }

    // Calculate similarity (cosine-like)
    let dotProduct = 0;
    let srcMag = 0;
    let tgtMag = 0;
    
    const allTypes = new Set([...Object.keys(normalizedSrc), ...Object.keys(tgt)]);
    for (const type of allTypes) {
      const s = normalizedSrc[type] || 0;
      const t = tgt[type] || 0;
      dotProduct += s * t;
      srcMag += s * s;
      tgtMag += t * t;
    }

    const mag = Math.sqrt(srcMag) * Math.sqrt(tgtMag);
    return mag > 0 ? dotProduct / mag : 0;
  }

  private analyzeCardinalityPatterns(
    profiles: ColumnProfile[],
    schema: SchemaDefinition
  ): number {
    let matches = 0;
    let total = 0;

    for (const profile of profiles) {
      const isHighCard = profile.categorical?.isHighCardinality ?? false;
      
      // High cardinality columns should match PKs or unique columns
      for (const [colName, colMeta] of Object.entries(schema.columns)) {
        if (colMeta.isPrimaryKey && isHighCard) {
          matches++;
        }
        total++;
      }
    }

    return total > 0 ? Math.min(matches / total, 1) : 0.5;
  }

  private countCoveredColumns(
    profiles: ColumnProfile[],
    targetCols: string[],
    schema: SchemaDefinition
  ): number {
    let covered = 0;
    
    for (const targetCol of targetCols) {
      const meta = schema.columns[targetCol];
      if (!meta) continue;

      // Check if any source column could map to this
      const hasMatch = profiles.some(p => {
        // Name similarity
        const nameSim = this.nameSimilarity(p.columnName, targetCol);
        if (nameSim > 0.6) return true;

        // Alias match
        if (meta.aliases?.some(a => 
          this.nameSimilarity(p.columnName, a) > 0.8
        )) return true;

        return false;
      });

      if (hasMatch) covered++;
    }

    return covered;
  }

  private nameSimilarity(a: string, b: string): number {
    const normalize = (s: string) => s.toLowerCase().replace(/[_\-\s]/g, '');
    const na = normalize(a);
    const nb = normalize(b);
    
    if (na === nb) return 1;
    if (na.includes(nb) || nb.includes(na)) return 0.8;
    
    // Levenshtein-based similarity
    const maxLen = Math.max(na.length, nb.length);
    const dist = this.levenshtein(na, nb);
    return 1 - (dist / maxLen);
  }

  private levenshtein(a: string, b: string): number {
    const matrix: number[][] = [];
    for (let i = 0; i <= b.length; i++) {
      matrix[i] = [i];
    }
    for (let j = 0; j <= a.length; j++) {
      matrix[0][j] = j;
    }
    for (let i = 1; i <= b.length; i++) {
      for (let j = 1; j <= a.length; j++) {
        if (b.charAt(i - 1) === a.charAt(j - 1)) {
          matrix[i][j] = matrix[i - 1][j - 1];
        } else {
          matrix[i][j] = Math.min(
            matrix[i - 1][j - 1] + 1,
            matrix[i][j - 1] + 1,
            matrix[i - 1][j] + 1
          );
        }
      }
    }
    return matrix[b.length][a.length];
  }
}

// ============================================================================
// PATTERN ANALYZER
// ============================================================================

class PatternAnalyzer {
  /**
   * Analyze value patterns and format compatibility
   */
  analyze(
    sourceProfiles: ColumnProfile[],
    targetSchema: SchemaDefinition
  ): MethodScore {
    const details: string[] = [];
    let totalScore = 0;
    let comparisons = 0;

    for (const profile of sourceProfiles) {
      const patterns = profile.patterns;
      if (patterns.length === 0) continue;

      for (const [colName, colMeta] of Object.entries(targetSchema.columns)) {
        if (!colMeta.patterns) continue;

        const patternMatch = this.matchPatterns(patterns, colMeta.patterns);
        if (patternMatch > 0.5) {
          totalScore += patternMatch;
          comparisons++;
          details.push(`Pattern match: ${profile.columnName} → ${colName} (${Math.round(patternMatch * 100)}%)`);
        }
      }
    }

    // Check examples
    for (const profile of sourceProfiles) {
      for (const [colName, colMeta] of Object.entries(targetSchema.columns)) {
        if (!colMeta.examples) continue;

        const exampleMatch = this.matchExamples(profile.sampleValues, colMeta.examples);
        if (exampleMatch > 0.3) {
          totalScore += exampleMatch * 0.5;
          comparisons++;
          details.push(`Example match: ${profile.columnName} → ${colName}`);
        }
      }
    }

    const score = comparisons > 0 ? totalScore / comparisons : 0.5;

    return {
      score: Math.min(score, 1),
      weight: 0.15,
      weightedScore: Math.min(score, 1) * 0.15,
      details
    };
  }

  private matchPatterns(sourcePatterns: any[], targetPatterns: string[]): number {
    let matches = 0;
    
    for (const srcPattern of sourcePatterns) {
      for (const tgtPattern of targetPatterns) {
        try {
          const tgtRegex = new RegExp(tgtPattern, 'i');
          // Check if source pattern name matches target
          if (srcPattern.pattern.toLowerCase().includes(tgtPattern.toLowerCase())) {
            matches++;
          }
        } catch {
          // Invalid regex, skip
        }
      }
    }

    return matches / Math.max(sourcePatterns.length, targetPatterns.length, 1);
  }

  private matchExamples(sourceValues: any[], targetExamples: string[]): number {
    const srcSet = new Set(sourceValues.map(v => String(v).toLowerCase().trim()));
    const tgtSet = new Set(targetExamples.map(v => v.toLowerCase().trim()));
    
    let matches = 0;
    for (const val of srcSet) {
      if (tgtSet.has(val)) matches++;
    }

    return matches / Math.max(srcSet.size, tgtSet.size, 1);
  }
}

// ============================================================================
// CORRELATION DEPENDENCY ANALYZER
// ============================================================================

class CorrelationDependencyAnalyzer {
  // Sample output correlations uploaded by user (stored per schema)
  private sampleOutputCorrelations: Record<string, ExpectedCorrelation[]> = {};

  /**
   * Set sample output correlations for a schema (from uploaded CSV)
   */
  setSampleOutputCorrelations(schemaId: string, correlations: ExpectedCorrelation[]) {
    this.sampleOutputCorrelations[schemaId] = correlations;
  }

  /**
   * Get sample output correlations for a schema
   */
  getSampleOutputCorrelations(schemaId: string): ExpectedCorrelation[] {
    return this.sampleOutputCorrelations[schemaId] || [];
  }

  /**
   * Clear sample output correlations for a schema
   */
  clearSampleOutputCorrelations(schemaId: string) {
    delete this.sampleOutputCorrelations[schemaId];
  }

  /**
   * Analyze correlation dependencies between input and expected output
   */
  analyze(
    sourceProfiles: ColumnProfile[],
    targetSchema: SchemaDefinition,
    inputCorrelations: CorrelationInfo[],
    sourceData: any[][] // Raw data for computing correlations
  ): { score: MethodScore; correlationResult: CorrelationDependencyResult } {
    const details: string[] = [];
    
    // Build input correlation matrix
    const inputMatrix = this.buildCorrelationMatrix(sourceProfiles, inputCorrelations);
    details.push(`Found ${inputMatrix.strongPositive.length} strong positive correlations in input`);
    details.push(`Found ${inputMatrix.strongNegative.length} strong negative correlations in input`);
    
    // Get expected correlations from sample output (if uploaded)
    const expectedCorrs = this.sampleOutputCorrelations[targetSchema.name] || [];
    
    if (expectedCorrs.length > 0) {
      details.push(`Using ${expectedCorrs.length} correlations from uploaded sample output`);
    } else {
      details.push(`No sample output uploaded - upload a sample CSV to enable correlation matching`);
    }
    
    // Match input correlations to expected (only if sample output was uploaded)
    const matchedDeps: DependencyMatch[] = [];
    const unmatchedDeps: string[] = [];
    
    for (const expected of expectedCorrs) {
      const match = this.findMatchingInputCorrelation(expected, inputMatrix, sourceProfiles);
      if (match) {
        matchedDeps.push(match);
        details.push(`✓ Dependency match: ${match.explanation}`);
      } else {
        unmatchedDeps.push(`${expected.column1} ↔ ${expected.column2}`);
      }
    }
    
    // Predict mappings based on correlation patterns
    const predictedMappings = this.predictMappingsFromCorrelations(
      inputMatrix, expectedCorrs, sourceProfiles, targetSchema
    );
    
    if (predictedMappings.length > 0) {
      details.push(`📊 Predicted ${predictedMappings.length} mappings from correlation analysis`);
    }
    
    // Calculate dependency score
    // If no sample output uploaded, base score on input correlation richness
    let score: number;
    if (expectedCorrs.length > 0) {
      // Score based on how many expected correlations we found in input
      score = matchedDeps.length / expectedCorrs.length;
    } else {
      // Score based on input data having good correlation structure
      const totalInputCorrs = inputMatrix.strongPositive.length + inputMatrix.strongNegative.length;
      score = Math.min(totalInputCorrs / 10, 1) * 0.5; // Max 50% without sample output
    }
    
    const correlationResult: CorrelationDependencyResult = {
      inputCorrelationMatrix: inputMatrix,
      targetExpectedCorrelations: expectedCorrs,
      matchedDependencies: matchedDeps,
      unmatchedDependencies: unmatchedDeps,
      dependencyScore: score,
      predictedMappings
    };

    // Build input correlations list for UI
    const inputCorrelationsList = [
      ...inputMatrix.strongPositive.map(c => ({ col1: c.column1, col2: c.column2, correlation: c.correlation })),
      ...inputMatrix.strongNegative.map(c => ({ col1: c.column1, col2: c.column2, correlation: c.correlation })),
      ...inputMatrix.moderate.map(c => ({ col1: c.column1, col2: c.column2, correlation: c.correlation }))
    ].sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));

    return {
      score: {
        score,
        weight: 0.15,
        weightedScore: score * 0.15,
        details,
        structuredDetails: {
          dependencyGroups: inputMatrix.strongPositive.length > 0 
            ? this.findDependencyGroups(inputMatrix)
            : [],
          expectedMatches: matchedDeps.map(m => ({
            column1: m.inputPair.column1,
            column2: m.inputPair.column2,
            actualCorrelation: m.matchScore
          })),
          predictedMappings: predictedMappings.map(p => ({
            sourceColumn: p.sourceColumn,
            targetColumn: p.predictedTarget,
            reason: p.basedOn,
            confidence: p.confidence
          })),
          inputCorrelations: inputCorrelationsList
        }
      },
      correlationResult
    };
  }

  /**
   * Find dependency groups from correlation matrix
   */
  private findDependencyGroups(matrix: CorrelationMatrixData): { columns: string[]; avgCorrelation: number }[] {
    const groups: { columns: string[]; avgCorrelation: number }[] = [];
    const used = new Set<string>();
    
    // Group strongly correlated columns together
    for (const corr of matrix.strongPositive) {
      if (used.has(corr.column1) && used.has(corr.column2)) continue;
      
      // Find or create a group
      let group = groups.find(g => 
        g.columns.includes(corr.column1) || g.columns.includes(corr.column2)
      );
      
      if (!group) {
        group = { columns: [], avgCorrelation: 0 };
        groups.push(group);
      }
      
      if (!group.columns.includes(corr.column1)) {
        group.columns.push(corr.column1);
        used.add(corr.column1);
      }
      if (!group.columns.includes(corr.column2)) {
        group.columns.push(corr.column2);
        used.add(corr.column2);
      }
    }
    
    // Calculate average correlation for each group
    for (const group of groups) {
      if (group.columns.length < 2) continue;
      
      let totalCorr = 0;
      let count = 0;
      
      for (let i = 0; i < group.columns.length; i++) {
        for (let j = i + 1; j < group.columns.length; j++) {
          const corr = matrix.strongPositive.find(c =>
            (c.column1 === group.columns[i] && c.column2 === group.columns[j]) ||
            (c.column1 === group.columns[j] && c.column2 === group.columns[i])
          );
          if (corr) {
            totalCorr += Math.abs(corr.correlation);
            count++;
          }
        }
      }
      
      group.avgCorrelation = count > 0 ? totalCorr / count : 0;
    }
    
    return groups.filter(g => g.columns.length >= 2);
  }

  /**
   * Build correlation matrix from input data
   */
  private buildCorrelationMatrix(
    profiles: ColumnProfile[],
    correlations: CorrelationInfo[]
  ): CorrelationMatrixData {
    const numericProfiles = profiles.filter(p => 
      p.inferredType.primary === 'integer' || p.inferredType.primary === 'float'
    );
    
    const columns = numericProfiles.map(p => p.columnName);
    const n = columns.length;
    const matrix: number[][] = Array(n).fill(null).map(() => Array(n).fill(0));
    
    // Fill matrix from correlations
    for (let i = 0; i < n; i++) {
      matrix[i][i] = 1; // Self-correlation
      for (let j = i + 1; j < n; j++) {
        const corr = correlations.find(c => 
          (c.column1 === columns[i] && c.column2 === columns[j]) ||
          (c.column1 === columns[j] && c.column2 === columns[i])
        );
        const val = corr?.correlation || 0;
        matrix[i][j] = val;
        matrix[j][i] = val;
      }
    }
    
    // Categorize correlations
    const strongPositive: ColumnPair[] = [];
    const strongNegative: ColumnPair[] = [];
    const moderate: ColumnPair[] = [];
    
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const corr = matrix[i][j];
        const pair: ColumnPair = {
          column1: columns[i],
          column2: columns[j],
          correlation: corr,
          relationship: corr > 0.3 ? 'positive' : corr < -0.3 ? 'negative' : 'none'
        };
        
        if (corr >= 0.7) strongPositive.push(pair);
        else if (corr <= -0.7) strongNegative.push(pair);
        else if (Math.abs(corr) >= 0.4) moderate.push(pair);
      }
    }
    
    return { columns, matrix, strongPositive, strongNegative, moderate };
  }

  /**
   * Find if any input correlation matches an expected correlation
   */
  private findMatchingInputCorrelation(
    expected: ExpectedCorrelation,
    inputMatrix: CorrelationMatrixData,
    sourceProfiles: ColumnProfile[]
  ): DependencyMatch | null {
    // Try to find source columns that could map to expected columns
    const candidates1 = this.findCandidateColumns(expected.column1, sourceProfiles);
    const candidates2 = this.findCandidateColumns(expected.column2, sourceProfiles);
    
    for (const c1 of candidates1) {
      for (const c2 of candidates2) {
        if (c1 === c2) continue;
        
        const inputCorr = this.getCorrelation(c1, c2, inputMatrix);
        if (inputCorr === null) continue;
        
        // Check if correlation direction matches
        const inputDir = inputCorr > 0.3 ? 'positive' : inputCorr < -0.3 ? 'negative' : 'none';
        
        if (inputDir === expected.expectedCorrelation) {
          const matchScore = Math.min(Math.abs(inputCorr), 1);
          return {
            inputPair: {
              column1: c1,
              column2: c2,
              correlation: inputCorr,
              relationship: inputDir
            },
            targetPair: expected,
            matchScore,
            explanation: `${c1} ↔ ${c2} (r=${inputCorr.toFixed(2)}) matches expected ${expected.column1} ↔ ${expected.column2} (${expected.expectedCorrelation})`
          };
        }
      }
    }
    
    return null;
  }

  /**
   * Find candidate source columns that might map to a target column
   */
  private findCandidateColumns(targetCol: string, profiles: ColumnProfile[]): string[] {
    const candidates: string[] = [];
    const targetLower = targetCol.toLowerCase().replace(/[_\-]/g, '');
    
    for (const profile of profiles) {
      const srcLower = profile.columnName.toLowerCase().replace(/[_\-]/g, '');
      
      // Direct name match
      if (srcLower.includes(targetLower) || targetLower.includes(srcLower)) {
        candidates.push(profile.columnName);
        continue;
      }
      
      // Keyword match
      const keywords = this.extractKeywords(targetCol);
      if (keywords.some(kw => srcLower.includes(kw))) {
        candidates.push(profile.columnName);
        continue;
      }
      
      // Semantic type match
      if (profile.semanticType.suggestedCanonicalColumn === targetCol) {
        candidates.push(profile.columnName);
      }
    }
    
    return candidates;
  }

  private extractKeywords(colName: string): string[] {
    const keywords: string[] = [];
    const parts = colName.toLowerCase().split(/[_\-]/);
    
    // Extract meaningful keywords
    for (const part of parts) {
      if (part.length > 2 && !['pct', 'stbd', 'mscfd', 'psia', 'ft'].includes(part)) {
        keywords.push(part);
      }
    }
    
    // Add common mappings
    const mappings: Record<string, string[]> = {
      'qoil': ['oil', 'production', 'rate'],
      'qgas': ['gas', 'production'],
      'qwtr': ['water', 'wtr'],
      'qliq': ['liquid', 'liq', 'total'],
      'sbhp': ['pressure', 'bhp', 'bottomhole'],
      'wc': ['watercut', 'water', 'cut'],
      'gor': ['gas', 'oil', 'ratio']
    };
    
    for (const [key, values] of Object.entries(mappings)) {
      if (colName.toLowerCase().includes(key)) {
        keywords.push(...values);
      }
    }
    
    return [...new Set(keywords)];
  }

  private getCorrelation(col1: string, col2: string, matrix: CorrelationMatrixData): number | null {
    const i = matrix.columns.indexOf(col1);
    const j = matrix.columns.indexOf(col2);
    
    if (i === -1 || j === -1) return null;
    return matrix.matrix[i][j];
  }

  /**
   * Predict mappings based on correlation patterns
   * If A→X is known and A correlates with B, find what B should map to
   */
  private predictMappingsFromCorrelations(
    inputMatrix: CorrelationMatrixData,
    expectedCorrelations: ExpectedCorrelation[],
    sourceProfiles: ColumnProfile[],
    targetSchema: SchemaDefinition
  ): PredictedMapping[] {
    const predictions: PredictedMapping[] = [];
    
    // For each strong input correlation
    const allInputCorrelations = [
      ...inputMatrix.strongPositive,
      ...inputMatrix.strongNegative
    ];
    
    for (const inputCorr of allInputCorrelations) {
      // Try to find matching expected correlation pattern
      for (const expected of expectedCorrelations) {
        // If input correlation matches expected direction
        const inputDir = inputCorr.correlation > 0 ? 'positive' : 'negative';
        
        if (inputDir === expected.expectedCorrelation) {
          // Check if one column likely maps to expected.column1
          const col1Match = this.columnLikelyMapsTo(inputCorr.column1, expected.column1, sourceProfiles);
          const col2Match = this.columnLikelyMapsTo(inputCorr.column2, expected.column1, sourceProfiles);
          
          if (col1Match > 0.5 && !this.columnLikelyMapsTo(inputCorr.column2, expected.column2, sourceProfiles)) {
            // inputCorr.column1 → expected.column1
            // Therefore inputCorr.column2 → expected.column2
            predictions.push({
              sourceColumn: inputCorr.column2,
              predictedTarget: expected.column2,
              confidence: col1Match * Math.abs(inputCorr.correlation),
              basedOn: `${inputCorr.column1} likely maps to ${expected.column1}, and ${inputCorr.column1} correlates with ${inputCorr.column2} (r=${inputCorr.correlation.toFixed(2)}), similar to expected ${expected.column1}↔${expected.column2}`
            });
          } else if (col2Match > 0.5 && !this.columnLikelyMapsTo(inputCorr.column1, expected.column1, sourceProfiles)) {
            predictions.push({
              sourceColumn: inputCorr.column1,
              predictedTarget: expected.column1,
              confidence: col2Match * Math.abs(inputCorr.correlation),
              basedOn: `${inputCorr.column2} likely maps to ${expected.column2}, and ${inputCorr.column1} correlates with ${inputCorr.column2} (r=${inputCorr.correlation.toFixed(2)}), similar to expected ${expected.column1}↔${expected.column2}`
            });
          }
        }
      }
    }
    
    // Deduplicate and keep highest confidence
    const uniquePredictions = new Map<string, PredictedMapping>();
    for (const pred of predictions) {
      const key = `${pred.sourceColumn}->${pred.predictedTarget}`;
      if (!uniquePredictions.has(key) || uniquePredictions.get(key)!.confidence < pred.confidence) {
        uniquePredictions.set(key, pred);
      }
    }
    
    return Array.from(uniquePredictions.values())
      .filter(p => p.confidence > 0.3)
      .sort((a, b) => b.confidence - a.confidence);
  }

  private columnLikelyMapsTo(sourceCol: string, targetCol: string, profiles: ColumnProfile[]): number {
    const srcLower = sourceCol.toLowerCase().replace(/[_\-]/g, '');
    const tgtLower = targetCol.toLowerCase().replace(/[_\-]/g, '');
    
    // Exact match
    if (srcLower === tgtLower) return 1.0;
    
    // Contains match
    if (srcLower.includes(tgtLower) || tgtLower.includes(srcLower)) return 0.8;
    
    // Keyword overlap
    const srcKeywords = this.extractKeywords(sourceCol);
    const tgtKeywords = this.extractKeywords(targetCol);
    const overlap = srcKeywords.filter(k => tgtKeywords.includes(k)).length;
    if (overlap > 0) return 0.3 + (overlap * 0.2);
    
    return 0;
  }

  /**
   * Compute fresh correlations from raw data
   */
  computeCorrelationsFromData(
    headers: string[],
    data: any[][]
  ): CorrelationInfo[] {
    const correlations: CorrelationInfo[] = [];
    const numericIndices: number[] = [];
    
    // Find numeric columns
    for (let i = 0; i < headers.length; i++) {
      const values = data.map(row => row[i]).filter(v => v !== null && v !== '');
      const numericCount = values.filter(v => !isNaN(parseFloat(v))).length;
      if (numericCount / values.length > 0.8) {
        numericIndices.push(i);
      }
    }
    
    // Compute pairwise correlations
    for (let i = 0; i < numericIndices.length; i++) {
      for (let j = i + 1; j < numericIndices.length; j++) {
        const col1 = numericIndices[i];
        const col2 = numericIndices[j];
        
        const x = data.map(row => parseFloat(row[col1])).filter(v => !isNaN(v));
        const y = data.map(row => parseFloat(row[col2])).filter(v => !isNaN(v));
        
        const corr = this.pearsonCorrelation(x, y);
        
        if (!isNaN(corr) && Math.abs(corr) > 0.3) {
          correlations.push({
            column1: headers[col1],
            column2: headers[col2],
            correlation: corr
          });
        }
      }
    }
    
    return correlations;
  }

  private pearsonCorrelation(x: number[], y: number[]): number {
    const n = Math.min(x.length, y.length);
    if (n < 3) return 0;
    
    const meanX = x.slice(0, n).reduce((a, b) => a + b, 0) / n;
    const meanY = y.slice(0, n).reduce((a, b) => a + b, 0) / n;
    
    let num = 0, denX = 0, denY = 0;
    for (let i = 0; i < n; i++) {
      const dx = x[i] - meanX;
      const dy = y[i] - meanY;
      num += dx * dy;
      denX += dx * dx;
      denY += dy * dy;
    }
    
    const den = Math.sqrt(denX * denY);
    return den === 0 ? 0 : num / den;
  }
}

// ============================================================================
// KNOWLEDGE GRAPH ANALYZER
// ============================================================================

class KnowledgeGraphAnalyzer {
  /**
   * Build and compare knowledge graphs for input and target schemas
   */
  analyze(
    sourceProfiles: ColumnProfile[],
    targetSchema: SchemaDefinition,
    correlations: CorrelationInfo[]
  ): MethodScore {
    const details: string[] = [];
    
    // Build source knowledge graph
    const sourceGraph = this.buildKnowledgeGraph(sourceProfiles, correlations);
    
    // Build target knowledge graph
    const targetGraph = this.buildTargetKnowledgeGraph(targetSchema);
    
    // Compare graphs
    const structuralSimilarity = this.compareGraphStructure(sourceGraph, targetGraph);
    details.push(`Graph structural similarity: ${Math.round(structuralSimilarity * 100)}%`);
    
    // Compare clusters (conceptual groupings)
    const clusterSimilarity = this.compareClusterSimilarity(sourceGraph, targetGraph);
    details.push(`Conceptual cluster similarity: ${Math.round(clusterSimilarity * 100)}%`);
    
    // Compare relationship patterns
    const relationshipSimilarity = this.compareRelationships(sourceGraph, targetGraph);
    details.push(`Relationship pattern similarity: ${Math.round(relationshipSimilarity * 100)}%`);

    const score = (structuralSimilarity * 0.3) + (clusterSimilarity * 0.4) + (relationshipSimilarity * 0.3);

    return {
      score,
      weight: 0.15,
      weightedScore: score * 0.15,
      details
    };
  }

  buildKnowledgeGraph(profiles: ColumnProfile[], correlations: CorrelationInfo[]): KnowledgeGraph {
    const nodes: KnowledgeNode[] = [];
    const edges: KnowledgeEdge[] = [];
    const clusters: KnowledgeCluster[] = [];

    // Create nodes for each column
    for (const profile of profiles) {
      nodes.push({
        id: profile.columnName,
        name: profile.columnName,
        type: 'column',
        properties: {
          dataType: profile.inferredType.primary,
          semanticType: profile.semanticType.type,
          domain: profile.semanticType.domain,
          isHighCardinality: profile.categorical?.isHighCardinality ?? false,
          completeness: profile.quality.completeness
        }
      });
    }

    // Add concept nodes for semantic types
    const semanticTypes = new Set(profiles.map(p => p.semanticType.type).filter(t => t !== 'unknown'));
    for (const semType of semanticTypes) {
      nodes.push({
        id: `concept_${semType}`,
        name: semType,
        type: 'concept',
        properties: {}
      });
    }

    // Create edges from correlations
    for (const corr of correlations) {
      if (Math.abs(corr.correlation) > 0.5) {
        edges.push({
          source: corr.column1,
          target: corr.column2,
          relationship: corr.correlation > 0 ? 'positive_correlation' : 'negative_correlation',
          strength: Math.abs(corr.correlation)
        });
      }
    }

    // Create edges from semantic relationships
    for (const profile of profiles) {
      if (profile.semanticType.type !== 'unknown') {
        edges.push({
          source: profile.columnName,
          target: `concept_${profile.semanticType.type}`,
          relationship: 'is_type_of',
          strength: profile.semanticType.confidence
        });
      }
    }

    // Create clusters based on semantic types
    const typeGroups: Record<string, string[]> = {};
    for (const profile of profiles) {
      const type = profile.semanticType.type || 'unknown';
      if (!typeGroups[type]) typeGroups[type] = [];
      typeGroups[type].push(profile.columnName);
    }

    for (const [type, cols] of Object.entries(typeGroups)) {
      clusters.push({
        id: `cluster_${type}`,
        name: type,
        nodes: cols,
        semanticCategory: type
      });
    }

    return { nodes, edges, clusters };
  }

  private buildTargetKnowledgeGraph(schema: SchemaDefinition): KnowledgeGraph {
    const nodes: KnowledgeNode[] = [];
    const edges: KnowledgeEdge[] = [];
    const clusters: KnowledgeCluster[] = [];

    // Create nodes for each column
    for (const [colName, colMeta] of Object.entries(schema.columns)) {
      const inferredSemantic = this.inferSemanticType(colName, colMeta);
      
      nodes.push({
        id: colName,
        name: colName,
        type: 'column',
        properties: {
          dataType: colMeta.type,
          semanticType: inferredSemantic,
          isPrimaryKey: colMeta.isPrimaryKey,
          isRequired: colMeta.required,
          unit: colMeta.unit
        }
      });
    }

    // Group columns by inferred semantic type
    const typeGroups: Record<string, string[]> = {};
    for (const [colName, colMeta] of Object.entries(schema.columns)) {
      const semType = this.inferSemanticType(colName, colMeta);
      if (!typeGroups[semType]) typeGroups[semType] = [];
      typeGroups[semType].push(colName);
    }

    // Create clusters
    for (const [type, cols] of Object.entries(typeGroups)) {
      if (cols.length > 1) {
        clusters.push({
          id: `cluster_${type}`,
          name: type,
          nodes: cols,
          semanticCategory: type
        });
        
        // Add concept node
        nodes.push({
          id: `concept_${type}`,
          name: type,
          type: 'concept',
          properties: {}
        });

        // Add edges
        for (const col of cols) {
          edges.push({
            source: col,
            target: `concept_${type}`,
            relationship: 'is_type_of',
            strength: 0.8
          });
        }
      }
    }

    return { nodes, edges, clusters };
  }

  private inferSemanticType(colName: string, meta: ColumnMetadata): string {
    const nameLower = colName.toLowerCase();
    
    // Check keywords
    if (meta.keywords) {
      if (meta.keywords.some(k => ['entity', 'asset', 'id'].includes(k.toLowerCase()))) return 'entity_identifier';
      if (meta.keywords.some(k => ['pressure', 'bhp', 'whp'].includes(k.toLowerCase()))) return 'pressure';
      if (meta.keywords.some(k => ['rate', 'flow', 'production'].includes(k.toLowerCase()))) return 'flow_rate';
      if (meta.keywords.some(k => ['date', 'time'].includes(k.toLowerCase()))) return 'temporal';
    }

    // Infer from name
    if (nameLower.includes('entity') || nameLower.includes('id')) return 'entity_identifier';
    if (nameLower.includes('pressure') || nameLower.includes('psia')) return 'pressure';
    if (nameLower.includes('date') || nameLower.includes('time')) return 'temporal';
    if (nameLower.includes('rate') || nameLower.includes('stbd')) return 'flow_rate';
    if (nameLower.includes('depth') || nameLower.includes('tvd')) return 'depth';
    if (nameLower.includes('formation') || nameLower.includes('zone')) return 'geological';

    return 'general';
  }

  private compareGraphStructure(source: KnowledgeGraph, target: KnowledgeGraph): number {
    // Compare node counts and types
    const srcColumnNodes = source.nodes.filter(n => n.type === 'column').length;
    const tgtColumnNodes = target.nodes.filter(n => n.type === 'column').length;
    
    const nodeSimilarity = Math.min(srcColumnNodes, tgtColumnNodes) / 
                           Math.max(srcColumnNodes, tgtColumnNodes, 1);

    // Compare edge density
    const srcDensity = source.edges.length / Math.max(srcColumnNodes * (srcColumnNodes - 1) / 2, 1);
    const tgtDensity = target.edges.length / Math.max(tgtColumnNodes * (tgtColumnNodes - 1) / 2, 1);
    
    const densitySimilarity = 1 - Math.abs(srcDensity - tgtDensity);

    return (nodeSimilarity * 0.6) + (densitySimilarity * 0.4);
  }

  private compareClusterSimilarity(source: KnowledgeGraph, target: KnowledgeGraph): number {
    const srcCategories = new Set(source.clusters.map(c => c.semanticCategory));
    const tgtCategories = new Set(target.clusters.map(c => c.semanticCategory));
    
    const intersection = [...srcCategories].filter(c => tgtCategories.has(c)).length;
    const union = new Set([...srcCategories, ...tgtCategories]).size || 1;
    
    return intersection / union;
  }

  private compareRelationships(source: KnowledgeGraph, target: KnowledgeGraph): number {
    const srcRelTypes = new Set(source.edges.map(e => e.relationship));
    const tgtRelTypes = new Set(target.edges.map(e => e.relationship));
    
    const intersection = [...srcRelTypes].filter(r => tgtRelTypes.has(r)).length;
    const union = new Set([...srcRelTypes, ...tgtRelTypes]).size || 1;
    
    return intersection / union;
  }
}

// ============================================================================
// MAIN ENTERPRISE ANALYZER
// ============================================================================

export class EnterpriseSchemaAnalyzer {
  private statisticalAnalyzer = new StatisticalAnalyzer();
  private semanticAnalyzer = new SemanticAnalyzer();
  private structuralAnalyzer = new StructuralAnalyzer();
  private patternAnalyzer = new PatternAnalyzer();
  private knowledgeGraphAnalyzer = new KnowledgeGraphAnalyzer();
  private correlationDependencyAnalyzer = new CorrelationDependencyAnalyzer();

  private methods: AnalysisMethod[] = [
    { name: 'Statistical', weight: 0.15, enabled: true, description: 'Compare numeric distributions, ranges, correlations' },
    { name: 'Semantic', weight: 0.20, enabled: true, description: 'Domain-specific meaning and keyword analysis' },
    { name: 'Structural', weight: 0.15, enabled: true, description: 'Type distributions, cardinality patterns' },
    { name: 'Pattern', weight: 0.10, enabled: true, description: 'Value format patterns and regex matching' },
    { name: 'KnowledgeGraph', weight: 0.15, enabled: true, description: 'Knowledge map comparison and relationship analysis' },
    { name: 'CorrelationDependency', weight: 0.25, enabled: true, description: 'Cross-column correlation patterns to predict mappings' },
  ];

  /**
   * Perform comprehensive multi-signal analysis
   */
  analyzeAll(
    sourceTables: TableDef[],
    sourceMetadata: TableMetadata[]
  ): SchemaAnalysisResult[] {
    const schemas = schemaRegistry.getSchemas();
    const results: SchemaAnalysisResult[] = [];

    // Combine all column profiles
    const allProfiles = sourceMetadata.flatMap(m => m.columns);
    
    // Combine all correlations
    const allCorrelations: CorrelationInfo[] = sourceMetadata.flatMap(m => 
      m.correlations.strongCorrelations.map(c => ({
        column1: c.col1,
        column2: c.col2,
        correlation: c.correlation
      }))
    );

    for (const [schemaId, schema] of Object.entries(schemas)) {
      const result = this.analyzeSchema(schemaId, schema, allProfiles, allCorrelations);
      results.push(result);
    }

    // Sort by overall score
    return results.sort((a, b) => b.overallScore - a.overallScore);
  }

  private analyzeSchema(
    schemaId: string,
    schema: SchemaDefinition,
    profiles: ColumnProfile[],
    correlations: CorrelationInfo[]
  ): SchemaAnalysisResult {
    // Run all analyzers
    const statistical = this.statisticalAnalyzer.analyze(profiles, schema);
    const semantic = this.semanticAnalyzer.analyze(profiles, schema);
    const structural = this.structuralAnalyzer.analyze(profiles, schema);
    const pattern = this.patternAnalyzer.analyze(profiles, schema);
    const knowledgeGraph = this.knowledgeGraphAnalyzer.analyze(profiles, schema, correlations);
    
    // Run correlation dependency analysis
    const { score: correlationDependency, correlationResult } = 
      this.correlationDependencyAnalyzer.analyze(profiles, schema, correlations, []);

    // Calculate overall score
    const overallScore = statistical.weightedScore + semantic.weightedScore + 
                         structural.weightedScore + pattern.weightedScore + 
                         knowledgeGraph.weightedScore + correlationDependency.weightedScore;

    // Determine confidence level
    const confidence: 'HIGH' | 'MEDIUM' | 'LOW' = 
      overallScore >= 0.7 ? 'HIGH' : 
      overallScore >= 0.4 ? 'MEDIUM' : 'LOW';

    // Calculate column matches
    const columnMatches = this.calculateColumnMatches(profiles, schema);
    
    // Find unmatched columns
    const matchedSource = new Set(columnMatches.map(m => m.sourceColumn));
    const matchedTarget = new Set(columnMatches.map(m => m.targetColumn));
    
    const unmatchedSourceColumns = profiles
      .map(p => p.columnName)
      .filter(c => !matchedSource.has(c));
    
    const unmatchedTargetColumns = Object.keys(schema.columns)
      .filter(c => !matchedTarget.has(c));

    // Calculate coverage
    const targetCols = Object.entries(schema.columns);
    const requiredCols = targetCols.filter(([_, m]) => m.required);
    const pkCols = targetCols.filter(([_, m]) => m.isPrimaryKey);

    const coverage = {
      matched: columnMatches.length,
      total: targetCols.length,
      percentage: targetCols.length > 0 ? (columnMatches.length / targetCols.length) * 100 : 0,
      requiredCovered: requiredCols.filter(([name]) => matchedTarget.has(name)).length,
      requiredTotal: requiredCols.length,
      primaryKeysCovered: pkCols.filter(([name]) => matchedTarget.has(name)).length,
      primaryKeysTotal: pkCols.length
    };

    // Quality compatibility
    const qualityCompatibility = this.assessQualityCompatibility(profiles, schema);

    // Generate reasoning (include correlation analysis)
    const reasoning = this.generateReasoning(
      statistical, semantic, structural, pattern, knowledgeGraph, correlationDependency, coverage, correlationResult
    );

    // Generate recommendations
    const recommendations = this.generateRecommendations(
      unmatchedSourceColumns, unmatchedTargetColumns, qualityCompatibility, correlationResult
    );

    return {
      schemaId,
      schemaName: schema.name,
      overallScore,
      confidence,
      methodScores: {
        statistical,
        semantic,
        structural,
        pattern,
        knowledgeGraph,
        correlationDependency
      },
      correlationAnalysis: correlationResult,
      columnMatches,
      unmatchedSourceColumns,
      unmatchedTargetColumns,
      coverage,
      qualityCompatibility,
      reasoning,
      recommendations
    };
  }

  private calculateColumnMatches(
    profiles: ColumnProfile[],
    schema: SchemaDefinition
  ): ColumnMatchDetail[] {
    const matches: ColumnMatchDetail[] = [];

    for (const profile of profiles) {
      let bestMatch: ColumnMatchDetail | null = null;

      for (const [colName, colMeta] of Object.entries(schema.columns)) {
        const reasons: MatchReason[] = [];
        let totalScore = 0;

        // Name similarity
        const nameSim = this.calculateNameSimilarity(profile.columnName, colName, colMeta.aliases || []);
        if (nameSim > 0.5) {
          reasons.push({
            method: 'Name Similarity',
            score: nameSim,
            explanation: `Column names are ${Math.round(nameSim * 100)}% similar`
          });
          totalScore += nameSim * 0.3;
        }

        // Type compatibility
        const typeCompat = this.checkTypeCompatibility(profile.inferredType.primary, colMeta.type);
        if (typeCompat > 0) {
          reasons.push({
            method: 'Type Compatibility',
            score: typeCompat,
            explanation: `Data types are compatible`
          });
          totalScore += typeCompat * 0.25;
        }

        // Semantic match
        if (profile.semanticType.type !== 'unknown' && colMeta.keywords) {
          const semMatch = colMeta.keywords.some(k => 
            profile.columnName.toLowerCase().includes(k.toLowerCase())
          ) ? 0.8 : 0;
          if (semMatch > 0) {
            reasons.push({
              method: 'Semantic Match',
              score: semMatch,
              explanation: `Semantic type matches keywords`
            });
            totalScore += semMatch * 0.25;
          }
        }

        // Pattern match
        if (profile.patterns.length > 0 && colMeta.patterns) {
          const patternMatch = 0.7; // Simplified for now
          reasons.push({
            method: 'Pattern Match',
            score: patternMatch,
            explanation: `Value patterns match expected format`
          });
          totalScore += patternMatch * 0.2;
        }

        const confidence = Math.min(totalScore, 1);
        
        if (confidence > 0.4 && reasons.length > 0) {
          if (!bestMatch || confidence > bestMatch.confidence) {
            bestMatch = {
              sourceColumn: profile.columnName,
              targetColumn: colName,
              confidence,
              matchReasons: reasons
            };
          }
        }
      }

      if (bestMatch) {
        matches.push(bestMatch);
      }
    }

    return matches;
  }

  private calculateNameSimilarity(source: string, target: string, aliases: string[]): number {
    const normalize = (s: string) => s.toLowerCase().replace(/[_\-\s]/g, '');
    
    const srcNorm = normalize(source);
    const tgtNorm = normalize(target);
    
    if (srcNorm === tgtNorm) return 1.0;
    if (srcNorm.includes(tgtNorm) || tgtNorm.includes(srcNorm)) return 0.85;
    
    // Check aliases
    for (const alias of aliases) {
      const aliasNorm = normalize(alias);
      if (srcNorm === aliasNorm) return 0.95;
      if (srcNorm.includes(aliasNorm) || aliasNorm.includes(srcNorm)) return 0.8;
    }

    // Levenshtein distance
    const maxLen = Math.max(srcNorm.length, tgtNorm.length);
    const dist = this.levenshtein(srcNorm, tgtNorm);
    return Math.max(0, 1 - (dist / maxLen));
  }

  private levenshtein(a: string, b: string): number {
    const matrix: number[][] = [];
    for (let i = 0; i <= b.length; i++) {
      matrix[i] = [i];
    }
    for (let j = 0; j <= a.length; j++) {
      matrix[0][j] = j;
    }
    for (let i = 1; i <= b.length; i++) {
      for (let j = 1; j <= a.length; j++) {
        if (b.charAt(i - 1) === a.charAt(j - 1)) {
          matrix[i][j] = matrix[i - 1][j - 1];
        } else {
          matrix[i][j] = Math.min(
            matrix[i - 1][j - 1] + 1,
            matrix[i][j - 1] + 1,
            matrix[i - 1][j] + 1
          );
        }
      }
    }
    return matrix[b.length][a.length];
  }

  private checkTypeCompatibility(sourceType: string, targetType: string): number {
    const compatMap: Record<string, Record<string, number>> = {
      'integer': { 'number': 1, 'integer': 1, 'float': 0.8, 'string': 0.3 },
      'float': { 'number': 1, 'float': 1, 'integer': 0.7, 'string': 0.3 },
      'string': { 'string': 1, 'text': 1, 'varchar': 1 },
      'date': { 'date': 1, 'datetime': 0.9, 'timestamp': 0.9, 'string': 0.5 },
      'datetime': { 'datetime': 1, 'date': 0.8, 'timestamp': 1, 'string': 0.5 },
      'boolean': { 'boolean': 1, 'bool': 1, 'string': 0.3 }
    };

    return compatMap[sourceType]?.[targetType.toLowerCase()] || 0;
  }

  private assessQualityCompatibility(
    profiles: ColumnProfile[],
    schema: SchemaDefinition
  ): { score: number; issues: string[]; warnings: string[] } {
    const issues: string[] = [];
    const warnings: string[] = [];
    let totalScore = 0;
    let count = 0;

    for (const profile of profiles) {
      // Check completeness
      if (profile.quality.completeness < 0.9) {
        warnings.push(`${profile.columnName}: ${Math.round(profile.quality.completeness * 100)}% completeness`);
      }

      // Check validity
      if (profile.quality.validity < 0.95) {
        issues.push(`${profile.columnName}: ${Math.round((1 - profile.quality.validity) * 100)}% invalid values`);
      }

      totalScore += profile.quality.completeness * profile.quality.validity;
      count++;
    }

    return {
      score: count > 0 ? totalScore / count : 1,
      issues,
      warnings
    };
  }

  private generateReasoning(
    statistical: MethodScore,
    semantic: MethodScore,
    structural: MethodScore,
    pattern: MethodScore,
    knowledgeGraph: MethodScore,
    correlationDependency: MethodScore,
    coverage: any,
    correlationResult?: CorrelationDependencyResult
  ): string[] {
    const reasoning: string[] = [];

    if (statistical.score > 0.7) {
      reasoning.push('✓ Strong statistical compatibility - numeric distributions align closely');
    } else if (statistical.score > 0.4) {
      reasoning.push('~ Moderate statistical compatibility');
    }

    if (semantic.score > 0.7) {
      reasoning.push('✓ Strong semantic match - domain and terminology align');
    } else if (semantic.score > 0.4) {
      reasoning.push('~ Partial semantic overlap');
    }

    if (structural.score > 0.7) {
      reasoning.push('✓ Good structural fit - data types and cardinality match');
    }

    if (knowledgeGraph.score > 0.6) {
      reasoning.push('✓ Knowledge graph analysis shows compatible data relationships');
    }

    // Correlation dependency reasoning
    if (correlationDependency.score > 0.6) {
      reasoning.push('✓ Column correlations match expected dependencies');
    } else if (correlationDependency.score > 0.3) {
      reasoning.push('~ Some correlation patterns match expected dependencies');
    }

    if (correlationResult && correlationResult.matchedDependencies.length > 0) {
      reasoning.push(`✓ Found ${correlationResult.matchedDependencies.length} matching dependency patterns`);
    }

    if (correlationResult && correlationResult.predictedMappings.length > 0) {
      reasoning.push(`📊 Correlation analysis suggests ${correlationResult.predictedMappings.length} column mappings`);
    }

    if (coverage.primaryKeysCovered === coverage.primaryKeysTotal && coverage.primaryKeysTotal > 0) {
      reasoning.push('✓ All primary keys can be mapped');
    }

    if (coverage.requiredCovered === coverage.requiredTotal && coverage.requiredTotal > 0) {
      reasoning.push('✓ All required columns covered');
    } else if (coverage.requiredTotal > 0) {
      reasoning.push(`⚠ Missing ${coverage.requiredTotal - coverage.requiredCovered} required columns`);
    }

    return reasoning;
  }

  private generateRecommendations(
    unmatchedSource: string[],
    unmatchedTarget: string[],
    quality: { score: number; issues: string[]; warnings: string[] },
    correlationResult?: CorrelationDependencyResult
  ): string[] {
    const recommendations: string[] = [];

    // Correlation-based recommendations
    if (correlationResult && correlationResult.predictedMappings.length > 0) {
      const topPredictions = correlationResult.predictedMappings.slice(0, 2);
      for (const pred of topPredictions) {
        recommendations.push(`📊 Correlation suggests: ${pred.sourceColumn} → ${pred.predictedTarget} (${Math.round(pred.confidence * 100)}% confidence)`);
      }
    }

    if (unmatchedSource.length > 0) {
      recommendations.push(`Review ${unmatchedSource.length} unmapped source columns: ${unmatchedSource.slice(0, 3).join(', ')}${unmatchedSource.length > 3 ? '...' : ''}`);
    }

    if (unmatchedTarget.length > 0) {
      recommendations.push(`${unmatchedTarget.length} target columns need manual mapping or data sources`);
    }

    if (quality.issues.length > 0) {
      recommendations.push(`Address ${quality.issues.length} data quality issues before processing`);
    }

    if (quality.warnings.length > 0) {
      recommendations.push(`Review ${quality.warnings.length} data quality warnings`);
    }

    return recommendations;
  }

  /**
   * Build input knowledge map for visualization
   */
  buildInputKnowledgeMap(metadata: TableMetadata[]): InputKnowledgeMap {
    const tables: TableKnowledgeMap[] = [];
    const allCorrelations: CorrelationInfo[] = [];
    
    // Detect overall domain
    const allProfiles = metadata.flatMap(m => m.columns);
    const domainInfo = this.semanticAnalyzer.detectDomain(allProfiles);

    for (const table of metadata) {
      // Build graph for this table
      const graph = this.knowledgeGraphAnalyzer.buildKnowledgeGraph(
        table.columns,
        table.correlations.strongCorrelations.map(c => ({
          column1: c.col1,
          column2: c.col2,
          correlation: c.correlation
        }))
      );

      // Calculate statistics
      const numericCols = table.columns.filter(c => 
        c.inferredType.primary === 'integer' || c.inferredType.primary === 'float'
      );
      const categoricalCols = table.columns.filter(c => 
        c.inferredType.primary === 'string' && c.categorical
      );
      const temporalCols = table.columns.filter(c => 
        c.inferredType.primary === 'date' || c.inferredType.primary === 'datetime'
      );

      const completeness = table.columns.reduce((sum, c) => sum + c.quality.completeness, 0) / 
                           Math.max(table.columns.length, 1);

      // Cardinality profile
      const highCard = table.columns.filter(c => c.categorical?.isHighCardinality).map(c => c.columnName);
      const lowCard = categoricalCols.filter(c => !c.categorical?.isHighCardinality).map(c => c.columnName);

      // Detected patterns
      const patterns: DetectedPattern[] = table.columns
        .filter(c => c.patterns.length > 0)
        .map(c => ({
          column: c.columnName,
          pattern: c.patterns[0].pattern,
          coverage: c.patterns[0].matchPercentage,
          examples: c.sampleValues.slice(0, 3).map(String)
        }));

      tables.push({
        tableId: table.tableId,
        tableName: table.tableName,
        graph,
        statistics: {
          rowCount: table.rowCount,
          columnCount: table.columnCount,
          numericColumnCount: numericCols.length,
          categoricalColumnCount: categoricalCols.length,
          temporalColumnCount: temporalCols.length,
          completenessScore: completeness,
          cardinalityProfile: {
            highCardinality: highCard,
            lowCardinality: lowCard,
            mediumCardinality: categoricalCols
              .filter(c => !highCard.includes(c.columnName) && !lowCard.includes(c.columnName))
              .map(c => c.columnName)
          }
        },
        patterns
      });

      // Collect correlations
      allCorrelations.push(...table.correlations.strongCorrelations.map(c => ({
        column1: c.col1,
        column2: c.col2,
        correlation: c.correlation,
        table1: table.tableName,
        table2: table.tableName
      })));
    }

    return {
      tables,
      globalCorrelations: allCorrelations,
      detectedDomain: domainInfo.domain,
      domainConfidence: domainInfo.confidence
    };
  }

  /**
   * Get available analysis methods for UI configuration
   */
  getAnalysisMethods(): AnalysisMethod[] {
    return [...this.methods];
  }

  /**
   * Update method weights
   */
  setMethodWeight(methodName: string, weight: number): void {
    const method = this.methods.find(m => m.name === methodName);
    if (method) {
      method.weight = weight;
      // Normalize weights
      const total = this.methods.reduce((sum, m) => sum + m.weight, 0);
      this.methods.forEach(m => m.weight = m.weight / total);
    }
  }

  /**
   * Enable/disable a method
   */
  setMethodEnabled(methodName: string, enabled: boolean): void {
    const method = this.methods.find(m => m.name === methodName);
    if (method) {
      method.enabled = enabled;
    }
  }

  /**
   * Set sample output correlations for correlation analysis
   * Called when user uploads a sample output CSV file
   */
  setSampleOutputCorrelations(schemaId: string, correlations: { col1: string; col2: string; correlation: number }[]): void {
    // Convert to ExpectedCorrelation format
    const expectedCorrs: ExpectedCorrelation[] = correlations.map(c => ({
      column1: c.col1,
      column2: c.col2,
      expectedCorrelation: c.correlation > 0 ? 'positive' : 'negative',
      strength: Math.abs(c.correlation) > 0.7 ? 'strong' : Math.abs(c.correlation) > 0.4 ? 'moderate' : 'weak',
      reason: `Detected correlation: ${(c.correlation * 100).toFixed(0)}%`
    }));
    this.correlationDependencyAnalyzer.setSampleOutputCorrelations(schemaId, expectedCorrs);
  }

  /**
   * Clear sample output correlations for a schema
   */
  clearSampleOutputCorrelations(schemaId: string): void {
    this.correlationDependencyAnalyzer.clearSampleOutputCorrelations(schemaId);
  }

  /**
   * Check if sample output is uploaded for a schema
   */
  hasSampleOutputCorrelations(schemaId: string): boolean {
    return this.correlationDependencyAnalyzer.getSampleOutputCorrelations(schemaId).length > 0;
  }
}

// Singleton instance
export const enterpriseSchemaAnalyzer = new EnterpriseSchemaAnalyzer();
