/**
 * Data Quality Service
 * Provides comprehensive data quality scoring and validation
 */

import { DataProfile, ColumnProfile, QualityIssue } from './dataProfiler';

export interface DataQualityReport {
  overallScore: number;
  dimensions: QualityDimension[];
  summary: QualitySummary;
  recommendations: QualityRecommendation[];
  timestamp: string;
}

export interface QualityDimension {
  name: 'completeness' | 'accuracy' | 'consistency' | 'uniqueness' | 'validity' | 'timeliness';
  score: number;
  weight: number;
  description: string;
  details: string[];
}

export interface QualitySummary {
  totalRows: number;
  totalColumns: number;
  qualityLevel: 'excellent' | 'good' | 'fair' | 'poor' | 'critical';
  issueCount: { high: number; medium: number; low: number };
  topIssues: string[];
}

export interface QualityRecommendation {
  priority: 'critical' | 'high' | 'medium' | 'low';
  category: string;
  title: string;
  description: string;
  impact: string;
  suggestedAction: string;
}

export interface DataQualityRule {
  id: string;
  name: string;
  type: 'not_null' | 'unique' | 'range' | 'pattern' | 'reference' | 'custom';
  column: string;
  parameters?: Record<string, any>;
  enabled: boolean;
}

export interface RuleValidationResult {
  ruleId: string;
  ruleName: string;
  passed: boolean;
  violationCount: number;
  violationPercentage: number;
  sampleViolations: any[];
}

export class DataQualityService {
  
  /**
   * Generate comprehensive quality report from data profile
   */
  generateQualityReport(profile: DataProfile): DataQualityReport {
    const dimensions = this.calculateQualityDimensions(profile);
    const overallScore = this.calculateOverallScore(dimensions);
    const summary = this.generateSummary(profile, dimensions);
    const recommendations = this.generateRecommendations(profile, dimensions);
    
    return {
      overallScore,
      dimensions,
      summary,
      recommendations,
      timestamp: new Date().toISOString()
    };
  }
  
  /**
   * Calculate quality dimensions
   */
  private calculateQualityDimensions(profile: DataProfile): QualityDimension[] {
    return [
      this.calculateCompleteness(profile),
      this.calculateAccuracy(profile),
      this.calculateConsistency(profile),
      this.calculateUniqueness(profile),
      this.calculateValidity(profile),
      this.calculateTimeliness(profile)
    ];
  }
  
  /**
   * Completeness: How much of the expected data is present
   */
  private calculateCompleteness(profile: DataProfile): QualityDimension {
    const columnCompleteness = profile.columns.map(c => c.completeness);
    const avgCompleteness = columnCompleteness.reduce((a, b) => a + b, 0) / columnCompleteness.length;
    
    const details: string[] = [];
    const incompleteColumns = profile.columns.filter(c => c.completeness < 90);
    
    if (incompleteColumns.length > 0) {
      details.push(`${incompleteColumns.length} columns have >10% missing values`);
      incompleteColumns.slice(0, 3).forEach(c => {
        details.push(`  • ${c.name}: ${(100 - c.completeness).toFixed(1)}% missing`);
      });
    } else {
      details.push('All columns have >90% completeness');
    }
    
    return {
      name: 'completeness',
      score: avgCompleteness,
      weight: 0.25,
      description: 'Measures the presence of required data values',
      details
    };
  }
  
  /**
   * Accuracy: How correct the data values are
   */
  private calculateAccuracy(profile: DataProfile): QualityDimension {
    let score = 100;
    const details: string[] = [];
    
    // Check for outliers in numeric columns
    const numericColumns = profile.columns.filter(c => c.dataType === 'number');
    let outlierColumns = 0;
    
    for (const col of numericColumns) {
      const outlierIssue = col.qualityIssues.find(i => i.type === 'outlier');
      if (outlierIssue && outlierIssue.percentage > 5) {
        outlierColumns++;
        score -= Math.min(10, outlierIssue.percentage);
      }
    }
    
    if (outlierColumns > 0) {
      details.push(`${outlierColumns} columns have potential outliers`);
    } else {
      details.push('No significant outliers detected');
    }
    
    // Check for mixed data types
    const mixedColumns = profile.columns.filter(c => c.dataType === 'mixed');
    if (mixedColumns.length > 0) {
      details.push(`${mixedColumns.length} columns have mixed data types`);
      score -= mixedColumns.length * 5;
    }
    
    return {
      name: 'accuracy',
      score: Math.max(0, score),
      weight: 0.20,
      description: 'Measures correctness and validity of data values',
      details
    };
  }
  
  /**
   * Consistency: How uniform the data is across the dataset
   */
  private calculateConsistency(profile: DataProfile): QualityDimension {
    let score = 100;
    const details: string[] = [];
    
    // Check for format consistency in string columns
    const stringColumns = profile.columns.filter(c => c.dataType === 'string');
    let inconsistentColumns = 0;
    
    for (const col of stringColumns) {
      if (col.patternSamples && col.patternSamples.length > 0) {
        const uniquePatterns = new Set(col.patternSamples).size;
        if (uniquePatterns > col.patternSamples.length * 0.5) {
          inconsistentColumns++;
        }
      }
    }
    
    if (inconsistentColumns > 0) {
      details.push(`${inconsistentColumns} columns have inconsistent formats`);
      score -= inconsistentColumns * 5;
    } else {
      details.push('Data formats are generally consistent');
    }
    
    // Check for duplicate rows
    if (profile.duplicatePercentage > 1) {
      details.push(`${profile.duplicatePercentage.toFixed(1)}% duplicate rows found`);
      score -= Math.min(20, profile.duplicatePercentage);
    }
    
    return {
      name: 'consistency',
      score: Math.max(0, score),
      weight: 0.15,
      description: 'Measures uniformity of data formats and values',
      details
    };
  }
  
  /**
   * Uniqueness: How distinct the data values are
   */
  private calculateUniqueness(profile: DataProfile): QualityDimension {
    let score = 100;
    const details: string[] = [];
    
    // Check for low uniqueness in key columns
    const potentialKeyColumns = profile.columns.filter(c => 
      c.name.toLowerCase().includes('id') || 
      c.name.toLowerCase().includes('key') ||
      c.name.toLowerCase().includes('code')
    );
    
    for (const col of potentialKeyColumns) {
      if (col.uniqueness < 100) {
        details.push(`${col.name}: ${col.uniqueness.toFixed(1)}% unique (expected 100%)`);
        score -= (100 - col.uniqueness) * 0.5;
      }
    }
    
    if (details.length === 0) {
      details.push('Key columns have appropriate uniqueness');
    }
    
    // Overall duplicate check
    if (profile.duplicateRows > 0) {
      score -= Math.min(15, (profile.duplicateRows / profile.rowCount) * 100);
    }
    
    return {
      name: 'uniqueness',
      score: Math.max(0, score),
      weight: 0.15,
      description: 'Measures distinctness of records and key values',
      details
    };
  }
  
  /**
   * Validity: How data conforms to defined rules
   */
  private calculateValidity(profile: DataProfile): QualityDimension {
    let score = 100;
    const details: string[] = [];
    
    // Check for PII issues
    const piiColumns = profile.columns.filter(c => 
      c.qualityIssues.some(i => i.type === 'pii_detected')
    );
    
    if (piiColumns.length > 0) {
      details.push(`⚠️ ${piiColumns.length} columns may contain PII data`);
      score -= piiColumns.length * 10;
    }
    
    // Check for invalid formats
    const invalidFormatIssues = profile.columns.flatMap(c => 
      c.qualityIssues.filter(i => i.type === 'invalid_format')
    );
    
    if (invalidFormatIssues.length > 0) {
      details.push(`${invalidFormatIssues.length} format validation issues`);
      score -= invalidFormatIssues.length * 5;
    }
    
    if (details.length === 0) {
      details.push('Data conforms to expected formats');
    }
    
    return {
      name: 'validity',
      score: Math.max(0, score),
      weight: 0.15,
      description: 'Measures conformance to business rules and constraints',
      details
    };
  }
  
  /**
   * Timeliness: How current the data is
   */
  private calculateTimeliness(profile: DataProfile): QualityDimension {
    let score = 100;
    const details: string[] = [];
    
    // Check date columns for recency
    const dateColumns = profile.columns.filter(c => c.dataType === 'date');
    
    for (const col of dateColumns) {
      if (col.maxDate) {
        const maxDate = new Date(col.maxDate);
        const daysSinceMax = Math.floor((Date.now() - maxDate.getTime()) / (1000 * 60 * 60 * 24));
        
        if (daysSinceMax > 365) {
          details.push(`${col.name}: Latest date is ${daysSinceMax} days old`);
          score -= 20;
        } else if (daysSinceMax > 90) {
          details.push(`${col.name}: Latest date is ${daysSinceMax} days old`);
          score -= 10;
        }
      }
    }
    
    if (details.length === 0) {
      details.push('Date fields appear current');
    }
    
    return {
      name: 'timeliness',
      score: Math.max(0, score),
      weight: 0.10,
      description: 'Measures how current and up-to-date the data is',
      details
    };
  }
  
  /**
   * Calculate overall weighted score
   */
  private calculateOverallScore(dimensions: QualityDimension[]): number {
    const weightedSum = dimensions.reduce((sum, d) => sum + d.score * d.weight, 0);
    const totalWeight = dimensions.reduce((sum, d) => sum + d.weight, 0);
    return Math.round(weightedSum / totalWeight);
  }
  
  /**
   * Generate summary
   */
  private generateSummary(profile: DataProfile, dimensions: QualityDimension[]): QualitySummary {
    const overallScore = this.calculateOverallScore(dimensions);
    
    // Count issues by severity
    const issueCount = { high: 0, medium: 0, low: 0 };
    const topIssues: string[] = [];
    
    for (const col of profile.columns) {
      for (const issue of col.qualityIssues) {
        issueCount[issue.severity]++;
        if (issue.severity === 'high' && topIssues.length < 5) {
          topIssues.push(`${col.name}: ${issue.description}`);
        }
      }
    }
    
    // Determine quality level
    let qualityLevel: QualitySummary['qualityLevel'];
    if (overallScore >= 90) qualityLevel = 'excellent';
    else if (overallScore >= 75) qualityLevel = 'good';
    else if (overallScore >= 60) qualityLevel = 'fair';
    else if (overallScore >= 40) qualityLevel = 'poor';
    else qualityLevel = 'critical';
    
    return {
      totalRows: profile.rowCount,
      totalColumns: profile.columnCount,
      qualityLevel,
      issueCount,
      topIssues
    };
  }
  
  /**
   * Generate recommendations
   */
  private generateRecommendations(profile: DataProfile, dimensions: QualityDimension[]): QualityRecommendation[] {
    const recommendations: QualityRecommendation[] = [];
    
    // Completeness recommendations
    const completeness = dimensions.find(d => d.name === 'completeness');
    if (completeness && completeness.score < 90) {
      const incompleteColumns = profile.columns.filter(c => c.completeness < 80);
      recommendations.push({
        priority: completeness.score < 70 ? 'critical' : 'high',
        category: 'Data Completeness',
        title: 'Address Missing Values',
        description: `${incompleteColumns.length} columns have significant missing data`,
        impact: 'Missing data can lead to incomplete analysis and incorrect conclusions',
        suggestedAction: 'Implement data imputation strategies or validate data collection process'
      });
    }
    
    // PII recommendations
    const piiColumns = profile.columns.filter(c => 
      c.qualityIssues.some(i => i.type === 'pii_detected')
    );
    if (piiColumns.length > 0) {
      recommendations.push({
        priority: 'critical',
        category: 'Data Privacy',
        title: 'Review Potential PII Data',
        description: `${piiColumns.length} columns may contain personally identifiable information`,
        impact: 'PII exposure can lead to compliance violations and security risks',
        suggestedAction: 'Apply data masking, encryption, or remove sensitive columns'
      });
    }
    
    // Uniqueness recommendations
    if (profile.duplicatePercentage > 5) {
      recommendations.push({
        priority: 'high',
        category: 'Data Quality',
        title: 'Remove Duplicate Records',
        description: `${profile.duplicatePercentage.toFixed(1)}% of records are duplicates`,
        impact: 'Duplicates can skew analysis and waste storage',
        suggestedAction: 'Implement deduplication logic based on key columns'
      });
    }
    
    // Accuracy recommendations
    const columnsWithOutliers = profile.columns.filter(c => 
      c.qualityIssues.some(i => i.type === 'outlier' && i.percentage > 5)
    );
    if (columnsWithOutliers.length > 0) {
      recommendations.push({
        priority: 'medium',
        category: 'Data Accuracy',
        title: 'Review Outlier Values',
        description: `${columnsWithOutliers.length} columns have significant outliers`,
        impact: 'Outliers can distort statistical analysis and ML models',
        suggestedAction: 'Validate outliers and apply appropriate handling (clip, remove, or transform)'
      });
    }
    
    // Type consistency recommendations
    const mixedTypeColumns = profile.columns.filter(c => c.dataType === 'mixed');
    if (mixedTypeColumns.length > 0) {
      recommendations.push({
        priority: 'medium',
        category: 'Data Consistency',
        title: 'Standardize Data Types',
        description: `${mixedTypeColumns.length} columns have mixed data types`,
        impact: 'Mixed types can cause processing errors and unexpected behavior',
        suggestedAction: 'Cast columns to appropriate types and handle conversion errors'
      });
    }
    
    return recommendations.sort((a, b) => {
      const priorityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
      return priorityOrder[a.priority] - priorityOrder[b.priority];
    });
  }
  
  /**
   * Validate data against custom rules
   */
  validateRules(data: Record<string, any>[], rules: DataQualityRule[]): RuleValidationResult[] {
    return rules.filter(r => r.enabled).map(rule => this.validateRule(data, rule));
  }
  
  /**
   * Validate a single rule
   */
  private validateRule(data: Record<string, any>[], rule: DataQualityRule): RuleValidationResult {
    let violations: any[] = [];
    
    switch (rule.type) {
      case 'not_null':
        violations = data.filter(row => 
          row[rule.column] === null || 
          row[rule.column] === undefined || 
          row[rule.column] === ''
        );
        break;
        
      case 'unique':
        const seen = new Set();
        violations = data.filter(row => {
          const value = row[rule.column];
          if (seen.has(value)) return true;
          seen.add(value);
          return false;
        });
        break;
        
      case 'range':
        const { min, max } = rule.parameters || {};
        violations = data.filter(row => {
          const value = Number(row[rule.column]);
          if (isNaN(value)) return true;
          if (min !== undefined && value < min) return true;
          if (max !== undefined && value > max) return true;
          return false;
        });
        break;
        
      case 'pattern':
        const pattern = new RegExp(rule.parameters?.pattern || '');
        violations = data.filter(row => !pattern.test(String(row[rule.column] || '')));
        break;
        
      case 'reference':
        const validValues = new Set(rule.parameters?.validValues || []);
        violations = data.filter(row => !validValues.has(row[rule.column]));
        break;
        
      case 'custom':
        try {
          const customFn = new Function('row', rule.parameters?.expression || 'return true');
          violations = data.filter(row => !customFn(row));
        } catch {
          violations = [];
        }
        break;
    }
    
    return {
      ruleId: rule.id,
      ruleName: rule.name,
      passed: violations.length === 0,
      violationCount: violations.length,
      violationPercentage: (violations.length / data.length) * 100,
      sampleViolations: violations.slice(0, 5)
    };
  }
}

// Export singleton
export const dataQualityService = new DataQualityService();
