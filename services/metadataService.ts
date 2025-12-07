/**
 * Metadata Service
 * 
 * Professional-grade column profiling and metadata extraction.
 * Creates rich metadata for each field to enable intelligent AI mapping.
 * 
 * Features:
 * - Statistical analysis (min, max, mean, std, percentiles)
 * - Data type inference with confidence scores
 * - Pattern detection (formats, regex patterns)
 * - Correlation analysis between numeric columns
 * - Data quality metrics (nulls, duplicates, outliers)
 * - Semantic type detection (entity_name, date, measurement, etc.)
 */

// --- Types ---

export interface ColumnMetadata {
  // Basic Info
  columnName: string;
  columnIndex: number;
  
  // Data Type Analysis
  inferredType: DataTypeInfo;
  
  // Statistical Profile (for numeric)
  statistics: NumericStatistics | null;
  
  // Categorical Profile (for strings/categories)
  categorical: CategoricalProfile | null;
  
  // Temporal Profile (for dates)
  temporal: TemporalProfile | null;
  
  // Data Quality
  quality: DataQualityMetrics;
  
  // Pattern Detection
  patterns: PatternInfo[];
  
  // Semantic Type (domain-specific)
  semanticType: SemanticTypeInfo;
  
  // Sample Values (representative)
  sampleValues: any[];
  
  // AI-Friendly Summary
  aiDescription: string;
}

export interface DataTypeInfo {
  primary: 'integer' | 'float' | 'string' | 'boolean' | 'date' | 'datetime' | 'mixed';
  confidence: number; // 0-1
  alternativeTypes: { type: string; confidence: number }[];
  rawTypeDistribution: Record<string, number>; // e.g., { "int": 85, "null": 10, "string": 5 }
}

export interface NumericStatistics {
  count: number;
  min: number;
  max: number;
  mean: number;
  median: number;
  std: number;
  variance: number;
  skewness: number;
  kurtosis: number;
  percentiles: { p25: number; p50: number; p75: number; p90: number; p99: number };
  outliers: { count: number; lowerBound: number; upperBound: number };
  histogram: { bucket: string; count: number }[];
}

export interface CategoricalProfile {
  uniqueCount: number;
  uniqueRatio: number; // unique/total
  topValues: { value: string; count: number; percentage: number }[];
  isHighCardinality: boolean; // > 50% unique
  entropy: number; // Information entropy
}

export interface TemporalProfile {
  format: string; // e.g., "YYYY-MM-DD", "MM/DD/YYYY"
  minDate: string;
  maxDate: string;
  range: string; // e.g., "2 years, 3 months"
  granularity: 'second' | 'minute' | 'hour' | 'day' | 'month' | 'year';
  hasTime: boolean;
  timezone: string | null;
}

export interface DataQualityMetrics {
  totalRows: number;
  nullCount: number;
  nullPercentage: number;
  emptyStringCount: number;
  duplicateCount: number;
  duplicatePercentage: number;
  completeness: number; // 0-1, (total - nulls) / total
  validity: number; // 0-1, rows matching expected type
  consistencyScore: number; // 0-1, format consistency
}

export interface PatternInfo {
  pattern: string;
  regex: string;
  matchCount: number;
  matchPercentage: number;
  description: string;
}

export interface SemanticTypeInfo {
  type: string; // e.g., "entity_identifier", "measurement", "date", "percentage"
  confidence: number;
  domain: string; // e.g., "oil_gas", "general", "temporal"
  unit: string | null; // e.g., "psia", "stbd", "ft"
  suggestedCanonicalColumn: string | null;
}

export interface TableMetadata {
  tableId: string;
  tableName: string;
  fileName: string;
  rowCount: number;
  columnCount: number;
  columns: ColumnMetadata[];
  correlations: CorrelationMatrix;
  generatedAt: string;
  version: string;
}

export interface CorrelationMatrix {
  columns: string[];
  matrix: number[][]; // Pearson correlation coefficients
  strongCorrelations: { col1: string; col2: string; correlation: number }[];
}

// --- Semantic Type Patterns ---

const SEMANTIC_PATTERNS: { 
  type: string; 
  domain: string;
  patterns: RegExp[];
  namePatterns: RegExp[];
  unit?: string;
}[] = [
  // World Data Domain
  {
    type: 'country_name',
    domain: 'world_data',
    patterns: [/^[A-Za-z\s\-']+$/],
    namePatterns: [/country/i, /nation/i, /state_name/i],
  },
  {
    type: 'country_code',
    domain: 'world_data',
    patterns: [/^[A-Z]{2,3}$/],
    namePatterns: [/iso2/i, /iso3/i, /country_code/i, /alpha2/i, /alpha3/i],
  },
  {
    type: 'year',
    domain: 'world_data',
    patterns: [/^(19|20)\d{2}$/],
    namePatterns: [/^year$/i, /fiscal_year/i, /academic_year/i],
  },
  {
    type: 'indicator_name',
    domain: 'world_data',
    patterns: [/^[A-Za-z\s_\-()]+$/],
    namePatterns: [/indicator/i, /metric/i, /series_name/i, /measure/i],
  },
  {
    type: 'indicator_code',
    domain: 'world_data',
    patterns: [/^[A-Z_\.]{2,20}$/],
    namePatterns: [/indicator_code/i, /series_code/i, /metric_code/i],
  },
  {
    type: 'value',
    domain: 'world_data',
    patterns: [/^\-?\d+\.?\d*$/],
    namePatterns: [/^value$/i, /obs_value/i, /amount/i, /estimate/i],
  },
  {
    type: 'population',
    domain: 'world_data',
    patterns: [/^\d+$/],
    namePatterns: [/population/i, /pop_total/i, /pop_count/i],
  },
  {
    type: 'life_expectancy',
    domain: 'world_data',
    patterns: [/^\d+\.?\d*$/],
    namePatterns: [/life_expectancy/i, /le_/i, /longevity/i],
    unit: 'years',
  },
  {
    type: 'gdp',
    domain: 'world_data',
    patterns: [/^\d+\.?\d*$/],
    namePatterns: [/gdp/i, /gross_domestic_product/i],
    unit: 'USD',
  },
  {
    type: 'energy_consumption',
    domain: 'world_data',
    patterns: [/^\d+\.?\d*$/],
    namePatterns: [/energy_consumption/i, /electricity_use/i, /energy_use/i],
    unit: 'kWh',
  },
  {
    type: 'education_metric',
    domain: 'world_data',
    patterns: [/^\d+\.?\d*%?$/],
    namePatterns: [/enrollment/i, /literacy/i, /schooling/i, /education/i],
  },
  {
    type: 'happiness_score',
    domain: 'world_data',
    patterns: [/^\d+\.?\d*$/],
    namePatterns: [/happiness/i, /score/i, /wellbeing/i],
  },
  {
    type: 'percentage',
    domain: 'general',
    patterns: [/^\d+\.?\d*%?$/, /^0?\.\d+$/],
    namePatterns: [/percent/i, /pct/i, /ratio/i, /fraction/i],
    unit: '%',
  },
  // General Domain
  {
    type: 'date',
    domain: 'temporal',
    patterns: [
      /^\d{4}[-/]\d{2}[-/]\d{2}$/,
      /^\d{2}[-/]\d{2}[-/]\d{4}$/,
      /^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/,
    ],
    namePatterns: [/date/i, /time/i, /stamp/i, /created/i, /updated/i, /period/i],
  },
  {
    type: 'identifier',
    domain: 'general',
    patterns: [/^[A-Za-z0-9_-]+$/],
    namePatterns: [/id$/i, /_id/i, /code/i, /key/i, /uuid/i],
  },
  {
    type: 'name',
    domain: 'general',
    patterns: [/^[A-Za-z\s'-]+$/],
    namePatterns: [/name/i, /title/i, /label/i, /description/i],
  },
  {
    type: 'boolean',
    domain: 'general',
    patterns: [/^(true|false|yes|no|1|0|y|n)$/i],
    namePatterns: [/is_/i, /has_/i, /flag/i, /active/i, /enabled/i],
  },
];

// --- Main Service ---

export class MetadataService {
  
  /**
   * Generate comprehensive metadata for a table
   */
  generateTableMetadata(
    tableId: string,
    tableName: string,
    fileName: string,
    headers: string[],
    rows: any[][]
  ): TableMetadata {
    const columns: ColumnMetadata[] = headers.map((header, index) => {
      const columnValues = rows.map(row => row[index]);
      return this.analyzeColumn(header, index, columnValues);
    });
    
    // Calculate correlations for numeric columns
    const correlations = this.calculateCorrelations(headers, rows, columns);
    
    return {
      tableId,
      tableName,
      fileName,
      rowCount: rows.length,
      columnCount: headers.length,
      columns,
      correlations,
      generatedAt: new Date().toISOString(),
      version: '1.0.0',
    };
  }
  
  /**
   * Analyze a single column deeply
   */
  analyzeColumn(name: string, index: number, values: any[]): ColumnMetadata {
    const nonNullValues = values.filter(v => v !== null && v !== undefined && v !== '');
    
    // Infer data type
    const inferredType = this.inferDataType(values);
    
    // Calculate statistics based on type
    let statistics: NumericStatistics | null = null;
    let categorical: CategoricalProfile | null = null;
    let temporal: TemporalProfile | null = null;
    
    if (inferredType.primary === 'integer' || inferredType.primary === 'float') {
      statistics = this.calculateNumericStatistics(nonNullValues);
    }
    
    if (inferredType.primary === 'string' || inferredType.primary === 'mixed') {
      categorical = this.calculateCategoricalProfile(nonNullValues);
    }
    
    if (inferredType.primary === 'date' || inferredType.primary === 'datetime') {
      temporal = this.calculateTemporalProfile(nonNullValues);
    }
    
    // Data quality
    const quality = this.calculateQualityMetrics(values, inferredType);
    
    // Pattern detection
    const patterns = this.detectPatterns(nonNullValues);
    
    // Semantic type
    const semanticType = this.detectSemanticType(name, nonNullValues, inferredType);
    
    // Sample values (diverse selection)
    const sampleValues = this.selectDiverseSamples(nonNullValues, 10);
    
    // Generate AI description
    const aiDescription = this.generateAIDescription(
      name, inferredType, statistics, categorical, temporal, quality, semanticType
    );
    
    return {
      columnName: name,
      columnIndex: index,
      inferredType,
      statistics,
      categorical,
      temporal,
      quality,
      patterns,
      semanticType,
      sampleValues,
      aiDescription,
    };
  }
  
  /**
   * Infer the data type with confidence
   */
  private inferDataType(values: any[]): DataTypeInfo {
    const typeCounts: Record<string, number> = {
      integer: 0,
      float: 0,
      string: 0,
      boolean: 0,
      date: 0,
      datetime: 0,
      null: 0,
    };
    
    values.forEach(val => {
      if (val === null || val === undefined || val === '') {
        typeCounts.null++;
        return;
      }
      
      const strVal = String(val).trim();
      
      // Check boolean
      if (/^(true|false|yes|no|1|0)$/i.test(strVal)) {
        typeCounts.boolean++;
        return;
      }
      
      // Check date
      if (this.isDateString(strVal)) {
        if (strVal.includes(':')) {
          typeCounts.datetime++;
        } else {
          typeCounts.date++;
        }
        return;
      }
      
      // Check numeric
      const numVal = parseFloat(strVal);
      if (!isNaN(numVal) && isFinite(numVal)) {
        if (Number.isInteger(numVal) && !strVal.includes('.')) {
          typeCounts.integer++;
        } else {
          typeCounts.float++;
        }
        return;
      }
      
      typeCounts.string++;
    });
    
    // Calculate percentages
    const total = values.length;
    const distribution: Record<string, number> = {};
    Object.entries(typeCounts).forEach(([type, count]) => {
      distribution[type] = Math.round((count / total) * 100);
    });
    
    // Determine primary type (excluding nulls)
    const nonNullTotal = total - typeCounts.null;
    const typeScores = Object.entries(typeCounts)
      .filter(([type]) => type !== 'null')
      .map(([type, count]) => ({ type, score: count / Math.max(nonNullTotal, 1) }))
      .sort((a, b) => b.score - a.score);
    
    const primary = typeScores[0]?.type || 'string';
    const confidence = typeScores[0]?.score || 0;
    
    return {
      primary: primary as DataTypeInfo['primary'],
      confidence: Math.round(confidence * 100) / 100,
      alternativeTypes: typeScores.slice(1, 3).map(t => ({
        type: t.type,
        confidence: Math.round(t.score * 100) / 100,
      })),
      rawTypeDistribution: distribution,
    };
  }
  
  /**
   * Check if a string is a date
   */
  private isDateString(val: string): boolean {
    // Common date patterns
    const datePatterns = [
      /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/, // YYYY-MM-DD or YYYY/MM/DD
      /^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}/, // MM-DD-YYYY or DD/MM/YY
      /^\d{1,2}\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/i,
      /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}/i,
    ];
    
    if (datePatterns.some(p => p.test(val))) {
      const parsed = new Date(val);
      return !isNaN(parsed.getTime());
    }
    
    return false;
  }
  
  /**
   * Calculate numeric statistics
   */
  private calculateNumericStatistics(values: any[]): NumericStatistics {
    const nums = values.map(v => parseFloat(v)).filter(n => !isNaN(n) && isFinite(n));
    
    if (nums.length === 0) {
      return this.emptyNumericStats();
    }
    
    const sorted = [...nums].sort((a, b) => a - b);
    const count = nums.length;
    const sum = nums.reduce((a, b) => a + b, 0);
    const mean = sum / count;
    
    // Variance and std
    const squaredDiffs = nums.map(n => Math.pow(n - mean, 2));
    const variance = squaredDiffs.reduce((a, b) => a + b, 0) / count;
    const std = Math.sqrt(variance);
    
    // Percentiles
    const percentile = (p: number) => {
      const idx = Math.ceil((p / 100) * count) - 1;
      return sorted[Math.max(0, Math.min(idx, count - 1))];
    };
    
    // Skewness
    const cubedDiffs = nums.map(n => Math.pow((n - mean) / std, 3));
    const skewness = std > 0 ? cubedDiffs.reduce((a, b) => a + b, 0) / count : 0;
    
    // Kurtosis
    const fourthDiffs = nums.map(n => Math.pow((n - mean) / std, 4));
    const kurtosis = std > 0 ? fourthDiffs.reduce((a, b) => a + b, 0) / count - 3 : 0;
    
    // Outliers (IQR method)
    const q1 = percentile(25);
    const q3 = percentile(75);
    const iqr = q3 - q1;
    const lowerBound = q1 - 1.5 * iqr;
    const upperBound = q3 + 1.5 * iqr;
    const outlierCount = nums.filter(n => n < lowerBound || n > upperBound).length;
    
    // Histogram (10 buckets)
    const histogram = this.createHistogram(nums, 10);
    
    return {
      count,
      min: sorted[0],
      max: sorted[count - 1],
      mean: Math.round(mean * 10000) / 10000,
      median: percentile(50),
      std: Math.round(std * 10000) / 10000,
      variance: Math.round(variance * 10000) / 10000,
      skewness: Math.round(skewness * 10000) / 10000,
      kurtosis: Math.round(kurtosis * 10000) / 10000,
      percentiles: {
        p25: percentile(25),
        p50: percentile(50),
        p75: percentile(75),
        p90: percentile(90),
        p99: percentile(99),
      },
      outliers: { count: outlierCount, lowerBound, upperBound },
      histogram,
    };
  }
  
  private emptyNumericStats(): NumericStatistics {
    return {
      count: 0, min: 0, max: 0, mean: 0, median: 0, std: 0, variance: 0,
      skewness: 0, kurtosis: 0,
      percentiles: { p25: 0, p50: 0, p75: 0, p90: 0, p99: 0 },
      outliers: { count: 0, lowerBound: 0, upperBound: 0 },
      histogram: [],
    };
  }
  
  private createHistogram(nums: number[], buckets: number): { bucket: string; count: number }[] {
    if (nums.length === 0) return [];
    
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const range = max - min || 1;
    const bucketSize = range / buckets;
    
    const histogram: { bucket: string; count: number }[] = [];
    for (let i = 0; i < buckets; i++) {
      const low = min + i * bucketSize;
      const high = min + (i + 1) * bucketSize;
      const count = nums.filter(n => n >= low && (i === buckets - 1 ? n <= high : n < high)).length;
      histogram.push({
        bucket: `${Math.round(low * 100) / 100}-${Math.round(high * 100) / 100}`,
        count,
      });
    }
    return histogram;
  }
  
  /**
   * Calculate categorical profile
   */
  private calculateCategoricalProfile(values: any[]): CategoricalProfile {
    const strValues = values.map(v => String(v).trim());
    const valueCounts = new Map<string, number>();
    
    strValues.forEach(v => {
      valueCounts.set(v, (valueCounts.get(v) || 0) + 1);
    });
    
    const uniqueCount = valueCounts.size;
    const total = strValues.length;
    const uniqueRatio = total > 0 ? uniqueCount / total : 0;
    
    // Top values
    const topValues = Array.from(valueCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([value, count]) => ({
        value,
        count,
        percentage: Math.round((count / total) * 10000) / 100,
      }));
    
    // Entropy
    const probabilities = Array.from(valueCounts.values()).map(c => c / total);
    const entropy = -probabilities.reduce((sum, p) => sum + (p > 0 ? p * Math.log2(p) : 0), 0);
    
    return {
      uniqueCount,
      uniqueRatio: Math.round(uniqueRatio * 10000) / 10000,
      topValues,
      isHighCardinality: uniqueRatio > 0.5,
      entropy: Math.round(entropy * 10000) / 10000,
    };
  }
  
  /**
   * Calculate temporal profile
   */
  private calculateTemporalProfile(values: any[]): TemporalProfile {
    const dates = values
      .map(v => new Date(v))
      .filter(d => !isNaN(d.getTime()))
      .sort((a, b) => a.getTime() - b.getTime());
    
    if (dates.length === 0) {
      return {
        format: 'unknown',
        minDate: '',
        maxDate: '',
        range: '',
        granularity: 'day',
        hasTime: false,
        timezone: null,
      };
    }
    
    const minDate = dates[0];
    const maxDate = dates[dates.length - 1];
    
    // Detect format from first value
    const firstVal = String(values[0]);
    let format = 'ISO';
    if (/^\d{4}-\d{2}-\d{2}$/.test(firstVal)) format = 'YYYY-MM-DD';
    else if (/^\d{2}\/\d{2}\/\d{4}$/.test(firstVal)) format = 'MM/DD/YYYY';
    else if (/^\d{2}-\d{2}-\d{4}$/.test(firstVal)) format = 'DD-MM-YYYY';
    
    // Calculate range
    const diffMs = maxDate.getTime() - minDate.getTime();
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    const years = Math.floor(diffDays / 365);
    const months = Math.floor((diffDays % 365) / 30);
    const range = years > 0 ? `${years} years, ${months} months` : `${diffDays} days`;
    
    // Detect granularity
    let granularity: TemporalProfile['granularity'] = 'day';
    if (firstVal.includes(':')) {
      if (firstVal.match(/:\d{2}:\d{2}/)) granularity = 'second';
      else granularity = 'minute';
    }
    
    return {
      format,
      minDate: minDate.toISOString().split('T')[0],
      maxDate: maxDate.toISOString().split('T')[0],
      range,
      granularity,
      hasTime: firstVal.includes(':'),
      timezone: null,
    };
  }
  
  /**
   * Calculate data quality metrics
   */
  private calculateQualityMetrics(values: any[], typeInfo: DataTypeInfo): DataQualityMetrics {
    const total = values.length;
    const nullCount = values.filter(v => v === null || v === undefined).length;
    const emptyStringCount = values.filter(v => v === '').length;
    
    // Duplicates
    const uniqueVals = new Set(values.map(v => String(v)));
    const duplicateCount = total - uniqueVals.size;
    
    // Validity (matches primary type)
    let validCount = 0;
    values.forEach(val => {
      if (val === null || val === undefined || val === '') return;
      
      const strVal = String(val);
      switch (typeInfo.primary) {
        case 'integer':
          if (!isNaN(parseInt(strVal))) validCount++;
          break;
        case 'float':
          if (!isNaN(parseFloat(strVal))) validCount++;
          break;
        case 'date':
        case 'datetime':
          if (!isNaN(new Date(strVal).getTime())) validCount++;
          break;
        default:
          validCount++;
      }
    });
    
    const nonNullTotal = total - nullCount - emptyStringCount;
    
    return {
      totalRows: total,
      nullCount,
      nullPercentage: Math.round((nullCount / total) * 10000) / 100,
      emptyStringCount,
      duplicateCount,
      duplicatePercentage: Math.round((duplicateCount / total) * 10000) / 100,
      completeness: Math.round(((total - nullCount - emptyStringCount) / total) * 10000) / 10000,
      validity: nonNullTotal > 0 ? Math.round((validCount / nonNullTotal) * 10000) / 10000 : 1,
      consistencyScore: typeInfo.confidence,
    };
  }
  
  /**
   * Detect patterns in values
   */
  private detectPatterns(values: any[]): PatternInfo[] {
    const strValues = values.map(v => String(v).trim());
    const total = strValues.length;
    const patterns: PatternInfo[] = [];
    
    const patternTests: { name: string; regex: RegExp; desc: string }[] = [
      { name: 'UUID', regex: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, desc: 'UUID format' },
      { name: 'Email', regex: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, desc: 'Email address' },
      { name: 'Phone', regex: /^[\d\s\-\+\(\)]{10,}$/, desc: 'Phone number' },
      { name: 'ISO_Date', regex: /^\d{4}-\d{2}-\d{2}$/, desc: 'ISO date (YYYY-MM-DD)' },
      { name: 'US_Date', regex: /^\d{2}\/\d{2}\/\d{4}$/, desc: 'US date (MM/DD/YYYY)' },
      { name: 'Integer', regex: /^-?\d+$/, desc: 'Integer number' },
      { name: 'Decimal', regex: /^-?\d+\.\d+$/, desc: 'Decimal number' },
      { name: 'Percentage', regex: /^\d+\.?\d*%$/, desc: 'Percentage value' },
      { name: 'Uppercase', regex: /^[A-Z\s]+$/, desc: 'All uppercase text' },
      { name: 'EntityId', regex: /^[A-Z]{2,4}[-_]?\d{2,5}[-_]?[A-Z]?$/i, desc: 'Entity identifier pattern' },
    ];
    
    patternTests.forEach(({ name, regex, desc }) => {
      const matchCount = strValues.filter(v => regex.test(v)).length;
      if (matchCount > total * 0.1) { // At least 10% match
        patterns.push({
          pattern: name,
          regex: regex.source,
          matchCount,
          matchPercentage: Math.round((matchCount / total) * 10000) / 100,
          description: desc,
        });
      }
    });
    
    return patterns.sort((a, b) => b.matchPercentage - a.matchPercentage);
  }
  
  /**
   * Detect semantic type (domain-specific meaning)
   */
  private detectSemanticType(
    columnName: string,
    values: any[],
    typeInfo: DataTypeInfo
  ): SemanticTypeInfo {
    let bestMatch: SemanticTypeInfo = {
      type: 'unknown',
      confidence: 0,
      domain: 'general',
      unit: null,
      suggestedCanonicalColumn: null,
    };
    
    for (const semantic of SEMANTIC_PATTERNS) {
      let confidence = 0;
      
      // Check column name
      if (semantic.namePatterns.some(p => p.test(columnName))) {
        confidence += 0.5;
      }
      
      // Check value patterns
      const strValues = values.slice(0, 100).map(v => String(v).trim());
      const patternMatches = strValues.filter(v => 
        semantic.patterns.some(p => p.test(v))
      ).length;
      const patternMatchRatio = patternMatches / Math.max(strValues.length, 1);
      confidence += patternMatchRatio * 0.5;
      
      if (confidence > bestMatch.confidence) {
        bestMatch = {
          type: semantic.type,
          confidence: Math.round(confidence * 100) / 100,
          domain: semantic.domain,
          unit: semantic.unit || null,
          suggestedCanonicalColumn: this.suggestCanonicalColumn(semantic.type, columnName),
        };
      }
    }
    
    return bestMatch;
  }
  
  /**
   * Suggest canonical column name based on semantic type
   */
  private suggestCanonicalColumn(semanticType: string, originalName: string): string | null {
    const canonicalMapping: Record<string, string> = {
      entity_identifier: 'entity_id',
      pressure_measurement: 'sbhp_psia',
      flow_rate: 'qoil_stbd',
      temperature: 'ftemp_f',
      depth_measurement: 'datum_depth_ft',
      formation_name: 'dim_minor_formation',
      area_identifier: 'dim_area_name',
      percentage: originalName.toLowerCase().includes('wc') ? 'wc_pct' : null,
      date: 'date',
    };
    
    return canonicalMapping[semanticType] || null;
  }
  
  /**
   * Select diverse sample values
   */
  private selectDiverseSamples(values: any[], count: number): any[] {
    if (values.length <= count) return values;
    
    const unique = [...new Set(values.map(v => String(v)))];
    if (unique.length <= count) return unique;
    
    // Sample evenly
    const step = Math.floor(unique.length / count);
    const samples: string[] = [];
    for (let i = 0; i < count && i * step < unique.length; i++) {
      samples.push(unique[i * step]);
    }
    return samples;
  }
  
  /**
   * Calculate correlation matrix for numeric columns
   */
  private calculateCorrelations(
    headers: string[],
    rows: any[][],
    columnMeta: ColumnMetadata[]
  ): CorrelationMatrix {
    // Find numeric columns
    const numericCols = columnMeta
      .filter(c => c.inferredType.primary === 'integer' || c.inferredType.primary === 'float')
      .map(c => c.columnIndex);
    
    if (numericCols.length < 2) {
      return { columns: [], matrix: [], strongCorrelations: [] };
    }
    
    const numericHeaders = numericCols.map(i => headers[i]);
    const matrix: number[][] = [];
    const strongCorrelations: { col1: string; col2: string; correlation: number }[] = [];
    
    for (let i = 0; i < numericCols.length; i++) {
      matrix[i] = [];
      for (let j = 0; j < numericCols.length; j++) {
        if (i === j) {
          matrix[i][j] = 1;
        } else if (j < i) {
          matrix[i][j] = matrix[j][i]; // Symmetric
        } else {
          const col1Values = rows.map(r => parseFloat(r[numericCols[i]])).filter(n => !isNaN(n));
          const col2Values = rows.map(r => parseFloat(r[numericCols[j]])).filter(n => !isNaN(n));
          const corr = this.pearsonCorrelation(col1Values, col2Values);
          matrix[i][j] = Math.round(corr * 10000) / 10000;
          
          // Lowered threshold from 0.7 to 0.5 to capture more correlations
          if (Math.abs(corr) > 0.5) {
            strongCorrelations.push({
              col1: numericHeaders[i],
              col2: numericHeaders[j],
              correlation: Math.round(corr * 10000) / 10000,
            });
          }
        }
      }
    }
    
    return { columns: numericHeaders, matrix, strongCorrelations };
  }
  
  /**
   * Calculate Pearson correlation coefficient
   */
  private pearsonCorrelation(x: number[], y: number[]): number {
    const n = Math.min(x.length, y.length);
    if (n < 2) return 0;
    
    const meanX = x.slice(0, n).reduce((a, b) => a + b, 0) / n;
    const meanY = y.slice(0, n).reduce((a, b) => a + b, 0) / n;
    
    let numerator = 0;
    let denomX = 0;
    let denomY = 0;
    
    for (let i = 0; i < n; i++) {
      const dx = x[i] - meanX;
      const dy = y[i] - meanY;
      numerator += dx * dy;
      denomX += dx * dx;
      denomY += dy * dy;
    }
    
    const denom = Math.sqrt(denomX * denomY);
    return denom === 0 ? 0 : numerator / denom;
  }
  
  /**
   * Generate AI-friendly description
   */
  private generateAIDescription(
    name: string,
    typeInfo: DataTypeInfo,
    stats: NumericStatistics | null,
    categorical: CategoricalProfile | null,
    temporal: TemporalProfile | null,
    quality: DataQualityMetrics,
    semantic: SemanticTypeInfo
  ): string {
    const parts: string[] = [];
    
    // Basic info
    parts.push(`Column "${name}" is a ${typeInfo.primary} type (${Math.round(typeInfo.confidence * 100)}% confidence).`);
    
    // Semantic meaning
    if (semantic.type !== 'unknown') {
      parts.push(`Semantic type: ${semantic.type} (${semantic.domain} domain).`);
      if (semantic.unit) parts.push(`Expected unit: ${semantic.unit}.`);
    }
    
    // Statistics
    if (stats) {
      parts.push(`Range: ${stats.min} to ${stats.max}, mean=${stats.mean}, std=${stats.std}.`);
      if (stats.outliers.count > 0) {
        parts.push(`Contains ${stats.outliers.count} outliers.`);
      }
    }
    
    // Categorical
    if (categorical) {
      parts.push(`${categorical.uniqueCount} unique values (${Math.round(categorical.uniqueRatio * 100)}% cardinality).`);
      if (categorical.topValues.length > 0) {
        const top3 = categorical.topValues.slice(0, 3).map(v => `"${v.value}"`).join(', ');
        parts.push(`Top values: ${top3}.`);
      }
    }
    
    // Temporal
    if (temporal) {
      parts.push(`Date range: ${temporal.minDate} to ${temporal.maxDate} (${temporal.range}).`);
      parts.push(`Format: ${temporal.format}, granularity: ${temporal.granularity}.`);
    }
    
    // Quality
    parts.push(`Completeness: ${Math.round(quality.completeness * 100)}%, validity: ${Math.round(quality.validity * 100)}%.`);
    if (quality.nullPercentage > 5) {
      parts.push(`Warning: ${quality.nullPercentage}% null values.`);
    }
    
    return parts.join(' ');
  }
}

// Default instance
export const metadataService = new MetadataService();

/**
 * Quick metadata generation for a parsed CSV
 */
export const generateMetadata = (
  tableId: string,
  tableName: string,
  fileName: string,
  headers: string[],
  rows: any[][]
): TableMetadata => {
  return metadataService.generateTableMetadata(tableId, tableName, fileName, headers, rows);
};
