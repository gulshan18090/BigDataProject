/**
 * Data Profiler Service
 * Provides column statistics, distributions, and quality metrics
 */

export interface ColumnProfile {
  name: string;
  dataType: 'string' | 'number' | 'date' | 'boolean' | 'mixed' | 'null';
  totalCount: number;
  nullCount: number;
  uniqueCount: number;
  completeness: number; // 0-100%
  uniqueness: number; // 0-100%
  
  // String-specific
  minLength?: number;
  maxLength?: number;
  avgLength?: number;
  patternSamples?: string[];
  
  // Numeric-specific
  min?: number;
  max?: number;
  mean?: number;
  median?: number;
  stdDev?: number;
  percentiles?: { p25: number; p50: number; p75: number; p95: number };
  
  // Date-specific
  minDate?: string;
  maxDate?: string;
  dateRange?: number; // days
  
  // Distribution
  topValues: { value: string; count: number; percentage: number }[];
  histogram?: { bucket: string; count: number }[];
  
  // Quality indicators
  qualityScore: number; // 0-100
  qualityIssues: QualityIssue[];
}

export interface QualityIssue {
  type: 'missing' | 'outlier' | 'inconsistent' | 'duplicate' | 'invalid_format' | 'pii_detected';
  severity: 'low' | 'medium' | 'high';
  description: string;
  affectedRows: number;
  percentage: number;
}

export interface DataProfile {
  tableName: string;
  rowCount: number;
  columnCount: number;
  profiledAt: string;
  overallQualityScore: number;
  columns: ColumnProfile[];
  correlations?: ColumnCorrelation[];
  duplicateRows: number;
  duplicatePercentage: number;
}

export interface ColumnCorrelation {
  column1: string;
  column2: string;
  correlation: number;
  type: 'numeric' | 'categorical';
}

// PII patterns for detection
const PII_PATTERNS = {
  email: /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/,
  phone: /^[\+]?[(]?[0-9]{3}[)]?[-\s\.]?[0-9]{3}[-\s\.]?[0-9]{4,6}$/,
  ssn: /^\d{3}-?\d{2}-?\d{4}$/,
  creditCard: /^\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}$/,
  ipAddress: /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/,
};

export class DataProfiler {
  
  /**
   * Profile an entire dataset
   */
  profileData(data: Record<string, any>[], tableName: string = 'dataset'): DataProfile {
    if (!data || data.length === 0) {
      return {
        tableName,
        rowCount: 0,
        columnCount: 0,
        profiledAt: new Date().toISOString(),
        overallQualityScore: 0,
        columns: [],
        duplicateRows: 0,
        duplicatePercentage: 0
      };
    }
    
    const columns = Object.keys(data[0]);
    const columnProfiles = columns.map(col => this.profileColumn(data, col));
    
    // Calculate duplicate rows
    const stringifiedRows = data.map(row => JSON.stringify(row));
    const uniqueRows = new Set(stringifiedRows);
    const duplicateRows = data.length - uniqueRows.size;
    
    // Calculate overall quality score
    const overallQualityScore = this.calculateOverallQuality(columnProfiles);
    
    // Calculate correlations for numeric columns
    const numericColumns = columnProfiles.filter(c => c.dataType === 'number');
    const correlations = this.calculateCorrelations(data, numericColumns.map(c => c.name));
    
    return {
      tableName,
      rowCount: data.length,
      columnCount: columns.length,
      profiledAt: new Date().toISOString(),
      overallQualityScore,
      columns: columnProfiles,
      correlations,
      duplicateRows,
      duplicatePercentage: (duplicateRows / data.length) * 100
    };
  }
  
  /**
   * Profile a single column
   */
  profileColumn(data: Record<string, any>[], columnName: string): ColumnProfile {
    const values = data.map(row => row[columnName]);
    const nonNullValues = values.filter(v => v !== null && v !== undefined && v !== '');
    const dataType = this.inferDataType(nonNullValues);
    
    const nullCount = values.length - nonNullValues.length;
    const uniqueValues = new Set(nonNullValues.map(v => String(v)));
    
    const profile: ColumnProfile = {
      name: columnName,
      dataType,
      totalCount: values.length,
      nullCount,
      uniqueCount: uniqueValues.size,
      completeness: ((values.length - nullCount) / values.length) * 100,
      uniqueness: (uniqueValues.size / Math.max(nonNullValues.length, 1)) * 100,
      topValues: this.getTopValues(nonNullValues),
      qualityScore: 0,
      qualityIssues: []
    };
    
    // Type-specific profiling
    if (dataType === 'number') {
      this.profileNumericColumn(profile, nonNullValues);
    } else if (dataType === 'string') {
      this.profileStringColumn(profile, nonNullValues);
    } else if (dataType === 'date') {
      this.profileDateColumn(profile, nonNullValues);
    }
    
    // Detect quality issues
    profile.qualityIssues = this.detectQualityIssues(profile, nonNullValues);
    profile.qualityScore = this.calculateColumnQuality(profile);
    
    return profile;
  }
  
  /**
   * Infer the data type of a column
   */
  private inferDataType(values: any[]): ColumnProfile['dataType'] {
    if (values.length === 0) return 'null';
    
    const sample = values.slice(0, Math.min(100, values.length));
    let numberCount = 0;
    let dateCount = 0;
    let booleanCount = 0;
    
    for (const value of sample) {
      if (typeof value === 'boolean' || value === 'true' || value === 'false') {
        booleanCount++;
      } else if (!isNaN(Number(value)) && value !== '') {
        numberCount++;
      } else if (this.isDate(value)) {
        dateCount++;
      }
    }
    
    const threshold = sample.length * 0.8;
    
    if (booleanCount >= threshold) return 'boolean';
    if (numberCount >= threshold) return 'number';
    if (dateCount >= threshold) return 'date';
    if (numberCount > 0 || dateCount > 0 || booleanCount > 0) return 'mixed';
    return 'string';
  }
  
  /**
   * Check if a value is a date
   */
  private isDate(value: any): boolean {
    if (value instanceof Date) return true;
    if (typeof value !== 'string') return false;
    
    // Common date patterns
    const datePatterns = [
      /^\d{4}-\d{2}-\d{2}$/,
      /^\d{2}\/\d{2}\/\d{4}$/,
      /^\d{4}\/\d{2}\/\d{2}$/,
      /^\d{2}-\d{2}-\d{4}$/,
    ];
    
    if (datePatterns.some(p => p.test(value))) return true;
    
    const parsed = Date.parse(value);
    return !isNaN(parsed) && value.length > 6;
  }
  
  /**
   * Profile numeric column
   */
  private profileNumericColumn(profile: ColumnProfile, values: any[]): void {
    const numbers = values.map(v => Number(v)).filter(n => !isNaN(n));
    if (numbers.length === 0) return;
    
    numbers.sort((a, b) => a - b);
    
    profile.min = numbers[0];
    profile.max = numbers[numbers.length - 1];
    profile.mean = numbers.reduce((a, b) => a + b, 0) / numbers.length;
    profile.median = numbers[Math.floor(numbers.length / 2)];
    
    // Standard deviation
    const squaredDiffs = numbers.map(n => Math.pow(n - profile.mean!, 2));
    profile.stdDev = Math.sqrt(squaredDiffs.reduce((a, b) => a + b, 0) / numbers.length);
    
    // Percentiles
    profile.percentiles = {
      p25: numbers[Math.floor(numbers.length * 0.25)],
      p50: numbers[Math.floor(numbers.length * 0.50)],
      p75: numbers[Math.floor(numbers.length * 0.75)],
      p95: numbers[Math.floor(numbers.length * 0.95)]
    };
    
    // Histogram
    profile.histogram = this.createHistogram(numbers);
  }
  
  /**
   * Profile string column
   */
  private profileStringColumn(profile: ColumnProfile, values: any[]): void {
    const strings = values.map(v => String(v));
    const lengths = strings.map(s => s.length);
    
    profile.minLength = Math.min(...lengths);
    profile.maxLength = Math.max(...lengths);
    profile.avgLength = lengths.reduce((a, b) => a + b, 0) / lengths.length;
    
    // Sample patterns
    profile.patternSamples = this.extractPatterns(strings.slice(0, 10));
  }
  
  /**
   * Profile date column
   */
  private profileDateColumn(profile: ColumnProfile, values: any[]): void {
    const dates = values
      .map(v => new Date(v))
      .filter(d => !isNaN(d.getTime()))
      .sort((a, b) => a.getTime() - b.getTime());
    
    if (dates.length === 0) return;
    
    profile.minDate = dates[0].toISOString().split('T')[0];
    profile.maxDate = dates[dates.length - 1].toISOString().split('T')[0];
    profile.dateRange = Math.ceil(
      (dates[dates.length - 1].getTime() - dates[0].getTime()) / (1000 * 60 * 60 * 24)
    );
  }
  
  /**
   * Get top N most frequent values
   */
  private getTopValues(values: any[], n: number = 10): ColumnProfile['topValues'] {
    const counts = new Map<string, number>();
    
    for (const value of values) {
      const key = String(value);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([value, count]) => ({
        value,
        count,
        percentage: (count / values.length) * 100
      }));
  }
  
  /**
   * Create histogram for numeric values
   */
  private createHistogram(values: number[], buckets: number = 10): ColumnProfile['histogram'] {
    if (values.length === 0) return [];
    
    const min = values[0];
    const max = values[values.length - 1];
    const range = max - min;
    const bucketSize = range / buckets;
    
    const histogram: { bucket: string; count: number }[] = [];
    
    for (let i = 0; i < buckets; i++) {
      const bucketMin = min + (i * bucketSize);
      const bucketMax = min + ((i + 1) * bucketSize);
      const count = values.filter(v => v >= bucketMin && (i === buckets - 1 ? v <= bucketMax : v < bucketMax)).length;
      
      histogram.push({
        bucket: `${bucketMin.toFixed(2)} - ${bucketMax.toFixed(2)}`,
        count
      });
    }
    
    return histogram;
  }
  
  /**
   * Extract patterns from string values
   */
  private extractPatterns(values: string[]): string[] {
    return values.map(v => {
      return v
        .replace(/[A-Z]/g, 'A')
        .replace(/[a-z]/g, 'a')
        .replace(/[0-9]/g, '9')
        .slice(0, 20);
    });
  }
  
  /**
   * Detect quality issues in a column
   */
  private detectQualityIssues(profile: ColumnProfile, values: any[]): QualityIssue[] {
    const issues: QualityIssue[] = [];
    
    // Missing values
    if (profile.nullCount > 0) {
      const percentage = (profile.nullCount / profile.totalCount) * 100;
      issues.push({
        type: 'missing',
        severity: percentage > 50 ? 'high' : percentage > 20 ? 'medium' : 'low',
        description: `${profile.nullCount} missing values (${percentage.toFixed(1)}%)`,
        affectedRows: profile.nullCount,
        percentage
      });
    }
    
    // Outliers for numeric columns
    if (profile.dataType === 'number' && profile.stdDev && profile.mean) {
      const outlierThreshold = 3 * profile.stdDev;
      const outliers = values.filter(v => {
        const num = Number(v);
        return Math.abs(num - profile.mean!) > outlierThreshold;
      });
      
      if (outliers.length > 0) {
        const percentage = (outliers.length / values.length) * 100;
        issues.push({
          type: 'outlier',
          severity: percentage > 10 ? 'high' : percentage > 5 ? 'medium' : 'low',
          description: `${outliers.length} potential outliers detected (>3σ from mean)`,
          affectedRows: outliers.length,
          percentage
        });
      }
    }
    
    // PII detection for string columns
    if (profile.dataType === 'string') {
      for (const [piiType, pattern] of Object.entries(PII_PATTERNS)) {
        const matches = values.filter(v => pattern.test(String(v)));
        if (matches.length > values.length * 0.1) {
          issues.push({
            type: 'pii_detected',
            severity: 'high',
            description: `Potential ${piiType.toUpperCase()} data detected`,
            affectedRows: matches.length,
            percentage: (matches.length / values.length) * 100
          });
        }
      }
    }
    
    // Low uniqueness (potential duplicate key)
    if (profile.uniqueness < 50 && profile.uniqueCount > 1) {
      issues.push({
        type: 'duplicate',
        severity: profile.uniqueness < 10 ? 'high' : 'medium',
        description: `Low uniqueness: ${profile.uniqueness.toFixed(1)}%`,
        affectedRows: profile.totalCount - profile.uniqueCount,
        percentage: 100 - profile.uniqueness
      });
    }
    
    return issues;
  }
  
  /**
   * Calculate column quality score
   */
  private calculateColumnQuality(profile: ColumnProfile): number {
    let score = 100;
    
    // Deduct for missing values
    score -= (100 - profile.completeness) * 0.5;
    
    // Deduct for quality issues
    for (const issue of profile.qualityIssues) {
      switch (issue.severity) {
        case 'high': score -= 15; break;
        case 'medium': score -= 8; break;
        case 'low': score -= 3; break;
      }
    }
    
    return Math.max(0, Math.min(100, score));
  }
  
  /**
   * Calculate overall dataset quality
   */
  private calculateOverallQuality(profiles: ColumnProfile[]): number {
    if (profiles.length === 0) return 0;
    
    const avgScore = profiles.reduce((sum, p) => sum + p.qualityScore, 0) / profiles.length;
    return Math.round(avgScore);
  }
  
  /**
   * Calculate correlations between numeric columns
   */
  private calculateCorrelations(data: Record<string, any>[], columns: string[]): ColumnCorrelation[] {
    const correlations: ColumnCorrelation[] = [];
    
    for (let i = 0; i < columns.length; i++) {
      for (let j = i + 1; j < columns.length; j++) {
        const col1 = columns[i];
        const col2 = columns[j];
        
        const pairs = data
          .filter(row => row[col1] != null && row[col2] != null)
          .map(row => [Number(row[col1]), Number(row[col2])]);
        
        if (pairs.length > 10) {
          const correlation = this.pearsonCorrelation(pairs);
          if (Math.abs(correlation) > 0.3) {
            correlations.push({
              column1: col1,
              column2: col2,
              correlation: Math.round(correlation * 100) / 100,
              type: 'numeric'
            });
          }
        }
      }
    }
    
    return correlations.sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));
  }
  
  /**
   * Calculate Pearson correlation coefficient
   */
  private pearsonCorrelation(pairs: number[][]): number {
    const n = pairs.length;
    const sumX = pairs.reduce((s, p) => s + p[0], 0);
    const sumY = pairs.reduce((s, p) => s + p[1], 0);
    const sumXY = pairs.reduce((s, p) => s + p[0] * p[1], 0);
    const sumX2 = pairs.reduce((s, p) => s + p[0] * p[0], 0);
    const sumY2 = pairs.reduce((s, p) => s + p[1] * p[1], 0);
    
    const numerator = n * sumXY - sumX * sumY;
    const denominator = Math.sqrt((n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY));
    
    return denominator === 0 ? 0 : numerator / denominator;
  }
}

// Export singleton instance
export const dataProfiler = new DataProfiler();
