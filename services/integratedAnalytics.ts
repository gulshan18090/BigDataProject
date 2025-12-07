/**
 * Integrated Analytics Engine
 * 
 * MERGING POWERS: Combines Knowledge Graph + Pipeline Engine + Data Analysis
 * 
 * ┌─────────────────────────────────────────────────────────────────────────┐
 * │                     UNIFIED INTELLIGENCE PLATFORM                        │
 * ├─────────────────────────────────────────────────────────────────────────┤
 * │                                                                          │
 * │  ┌──────────────┐    ┌──────────────┐    ┌──────────────┐               │
 * │  │  Knowledge   │    │   Pipeline   │    │    Data      │               │
 * │  │    Graph     │ ←→ │    Engine    │ ←→ │  Analysis    │               │
 * │  └──────────────┘    └──────────────┘    └──────────────┘               │
 * │         │                   │                   │                        │
 * │         └───────────────────┴───────────────────┘                        │
 * │                             │                                            │
 * │                    ┌────────┴────────┐                                   │
 * │                    │   INTEGRATED    │                                   │
 * │                    │    INSIGHTS     │                                   │
 * │                    └─────────────────┘                                   │
 * │                                                                          │
 * └─────────────────────────────────────────────────────────────────────────┘
 * 
 * FEATURES:
 * 1. Knowledge-Aware Pipeline: Uses graph relationships to improve join detection
 * 2. Graph-Enhanced Mappings: Uses pipeline mappings to enrich knowledge graph
 * 3. Unified Quality Metrics: Combines quality from both systems
 * 4. Smart Recommendations: AI-driven suggestions based on all data
 * 5. Cross-System Lineage: Full traceability from source to output
 * 6. Pattern Recognition: Detects anomalies using combined intelligence
 */

import { TableDef, ColumnDef, Mapping, DataType, Transformation } from '../types';
import { 
  EnhancedKnowledgeGraph, 
  EnhancedGraphNode, 
  EnhancedGraphEdge,
  RelationshipType,
  AssetType,
  TimeSeriesConfig,
  enterpriseKnowledgeGraphBuilder,
  analyzeTimeSeries
} from './enterpriseKnowledgeGraph';
import { 
  PipelineEngine, 
  PipelineResult, 
  PipelineReport,
  PipelineOptions,
  JoinPlan,
  MappingDecision 
} from './pipelineEngine';
import { TableMetadata, ColumnMetadata, generateMetadata } from './metadataService';
import { 
  shouldUseBackend, 
  runAnalyticsViaBackend,
  AnalyticsResponse 
} from './backendService';

// Size thresholds for backend offloading
const BACKEND_THRESHOLDS = {
  TOTAL_ROWS_THRESHOLD: 10000, // Use backend if combined rows > 10k
};

// ============================================================================
// INTEGRATED TYPES
// ============================================================================

/**
 * Unified insight combining knowledge from all systems
 */
export interface UnifiedInsight {
  id: string;
  category: 'join' | 'mapping' | 'quality' | 'pattern' | 'recommendation' | 'anomaly';
  severity: 'info' | 'warning' | 'critical' | 'success';
  title: string;
  description: string;
  affectedEntities: {
    tables?: string[];
    columns?: string[];
    relationships?: string[];
  };
  suggestedAction?: string;
  confidence: number;
  sources: ('knowledge_graph' | 'pipeline' | 'statistics' | 'user')[];
  metadata?: Record<string, any>;
}

/**
 * Cross-referenced relationship enriched with both systems' data
 */
export interface EnrichedRelationship {
  id: string;
  sourceColumn: { table: string; column: string; type: DataType };
  targetColumn: { table: string; column: string; type: DataType };
  
  // From Knowledge Graph
  graphRelationship?: RelationshipType;
  graphConfidence: number;
  correlationValue?: number;
  
  // From Pipeline Engine
  pipelineJoin?: boolean;
  joinVotingMethods?: string[];
  joinConfidence: number;
  
  // From User Mappings
  userConfirmed: boolean;
  userMappingId?: string;
  
  // Combined score
  unifiedConfidence: number;
  unifiedType: 'exact_match' | 'strong_relation' | 'potential_link' | 'weak_signal';
  
  // Recommendations
  recommendation?: string;
}

/**
 * Integrated analytics result
 */
export interface IntegratedAnalyticsResult {
  // Core results
  knowledgeGraph: EnhancedKnowledgeGraph;
  pipelineResult?: PipelineResult;
  
  // Unified insights
  insights: UnifiedInsight[];
  enrichedRelationships: EnrichedRelationship[];
  
  // Quality summary
  unifiedQuality: {
    overallScore: number;
    dataCompleteness: number;
    relationshipCoverage: number;
    mappingConfidence: number;
    anomalyCount: number;
    recommendations: string[];
  };
  
  // Patterns detected across systems
  crossSystemPatterns: {
    timeSeriesCorrelations: { col1: string; col2: string; lag: number; correlation: number }[];
    hierarchyMismatches: { expected: string; found: string; table: string }[];
    duplicatePatterns: { pattern: string; tables: string[]; columns: string[] }[];
    anomalies: { type: string; column: string; description: string; severity: string }[];
  };
  
  // Execution metadata
  timestamp: Date;
  executionTimeMs: number;
  systemsUsed: string[];
}

/**
 * Smart recommendation based on integrated analysis
 */
export interface SmartRecommendation {
  id: string;
  type: 'join_key' | 'mapping' | 'cleaning' | 'schema' | 'quality' | 'optimization';
  priority: 'high' | 'medium' | 'low';
  title: string;
  description: string;
  rationale: string[];
  suggestedAction: {
    actionType: string;
    parameters: Record<string, any>;
    code?: string;
  };
  expectedImpact: {
    metric: string;
    improvement: number;
    description: string;
  };
  sources: string[];
}

// ============================================================================
// INTEGRATED ANALYTICS ENGINE
// ============================================================================

export class IntegratedAnalyticsEngine {
  private knowledgeGraph: EnhancedKnowledgeGraph | null = null;
  private pipelineEngine: PipelineEngine | null = null;
  private tableMetadata: Map<string, TableMetadata> = new Map();
  private userMappings: Mapping[] = [];
  private insights: UnifiedInsight[] = [];
  private enrichedRelationships: EnrichedRelationship[] = [];
  
  /**
   * Run full integrated analysis
   * 
   * For large datasets (>10k total rows), heavy operations are offloaded to backend
   */
  async runIntegratedAnalysis(
    tables: TableDef[],
    rawData: Map<string, any[][]>,
    userMappings: Mapping[] = [],
    targetSchema?: TableDef,
    options?: Partial<PipelineOptions>
  ): Promise<IntegratedAnalyticsResult> {
    const startTime = Date.now();
    this.userMappings = userMappings;
    this.insights = [];
    this.enrichedRelationships = [];
    
    // Calculate total rows to decide on backend offloading
    let totalRows = 0;
    rawData.forEach(rows => { totalRows += rows.length; });
    const useBackendAnalytics = totalRows > BACKEND_THRESHOLDS.TOTAL_ROWS_THRESHOLD;
    
    console.log(`[IntegratedAnalytics] Starting unified analysis: ${tables.length} tables, ${totalRows} total rows`);
    console.log(`[IntegratedAnalytics] Backend offloading: ${useBackendAnalytics ? 'YES' : 'NO'}`);
    
    // =======================================================================
    // PHASE 1: BUILD METADATA (use backend for large datasets)
    // =======================================================================
    
    if (useBackendAnalytics) {
      // Try to use backend for heavy statistics/correlations
      const backendAnalytics = await this.runBackendAnalytics(tables, rawData);
      if (backendAnalytics) {
        console.log(`[IntegratedAnalytics] Backend analytics completed`);
        // Merge backend results into local metadata
        this.mergeBackendAnalytics(tables, backendAnalytics);
      }
    }
    
    // Generate local metadata (either as primary or to fill gaps)
    for (const table of tables) {
      if (!this.tableMetadata.has(table.id)) {
        const rows = rawData.get(table.id) || [];
        const headers = table.columns.map(c => c.name);
        // Use sampling for large tables to avoid memory issues
        const sampledRows = rows.length > 5000 ? rows.slice(0, 5000) : rows;
        const metadata = generateMetadata(table.id, table.name, table.name, headers, sampledRows);
        this.tableMetadata.set(table.id, metadata);
      }
    }
    
    // Convert raw data to record format for knowledge graph
    const dataMap = new Map<string, Record<string, any>[]>();
    tables.forEach(table => {
      const rows = rawData.get(table.id) || [];
      const headers = table.columns.map(c => c.name);
      // Use sampling for large tables
      const sampledRows = rows.length > 5000 ? rows.slice(0, 5000) : rows;
      const records = sampledRows.map(row => {
        const record: Record<string, any> = {};
        headers.forEach((h, i) => { record[h] = row[i]; });
        return record;
      });
      dataMap.set(table.id, records);
    });
    
    // Build enhanced knowledge graph
    this.knowledgeGraph = await enterpriseKnowledgeGraphBuilder.build(
      tables,
      this.tableMetadata,
      dataMap
    );
    
    console.log(`[IntegratedAnalytics] Knowledge graph: ${this.knowledgeGraph.nodes.length} nodes, ${this.knowledgeGraph.edges.length} edges`);
    
    // =======================================================================
    // PHASE 2: RUN PIPELINE ANALYSIS (if target schema provided)
    // =======================================================================
    
    let pipelineResult: PipelineResult | undefined;
    
    if (targetSchema) {
      this.pipelineEngine = new PipelineEngine();
      pipelineResult = await this.pipelineEngine.runPipeline({
        inputTables: tables,
        targetSchema,
        options: {
          autoJoin: true,
          autoMap: true,
          autoClean: true,
          fillNulls: 'none',
          deduplicateBy: null,
          dateFormat: 'YYYY-MM-DD',
          ...options
        }
      }, rawData);
      
      console.log(`[IntegratedAnalytics] Pipeline: ${pipelineResult.data.length} rows, ${pipelineResult.report.joinPlan.length} joins`);
    }
    
    // =======================================================================
    // PHASE 3: CROSS-REFERENCE AND ENRICH RELATIONSHIPS
    // =======================================================================
    
    this.enrichRelationships(tables, pipelineResult?.report);
    
    // =======================================================================
    // PHASE 4: GENERATE UNIFIED INSIGHTS
    // =======================================================================
    
    this.generateUnifiedInsights(tables, pipelineResult?.report);
    
    // =======================================================================
    // PHASE 5: DETECT CROSS-SYSTEM PATTERNS
    // =======================================================================
    
    const crossSystemPatterns = this.detectCrossSystemPatterns(tables, dataMap);
    
    // =======================================================================
    // PHASE 6: CALCULATE UNIFIED QUALITY
    // =======================================================================
    
    const unifiedQuality = this.calculateUnifiedQuality(pipelineResult?.report);
    
    const executionTimeMs = Date.now() - startTime;
    console.log(`[IntegratedAnalytics] Complete in ${executionTimeMs}ms`);
    
    return {
      knowledgeGraph: this.knowledgeGraph,
      pipelineResult,
      insights: this.insights,
      enrichedRelationships: this.enrichedRelationships,
      unifiedQuality,
      crossSystemPatterns,
      timestamp: new Date(),
      executionTimeMs,
      systemsUsed: [
        'knowledge_graph',
        'metadata_service',
        ...(pipelineResult ? ['pipeline_engine'] : []),
        ...(userMappings.length > 0 ? ['user_mappings'] : [])
      ]
    };
  }
  
  /**
   * Enrich relationships by cross-referencing all systems
   */
  private enrichRelationships(tables: TableDef[], pipelineReport?: PipelineReport): void {
    if (!this.knowledgeGraph) return;
    
    const relationshipMap = new Map<string, EnrichedRelationship>();
    
    // =======================================================================
    // Step 1: Add relationships from Knowledge Graph
    // =======================================================================
    
    for (const edge of this.knowledgeGraph.edges) {
      if (edge.relationshipType === 'BELONGS_TO') continue; // Skip hierarchy edges
      
      const sourceNode = this.knowledgeGraph.nodes.find(n => n.id === edge.source);
      const targetNode = this.knowledgeGraph.nodes.find(n => n.id === edge.target);
      
      if (!sourceNode || !targetNode || sourceNode.type !== 'column' || targetNode.type !== 'column') continue;
      
      const key = this.makeRelationshipKey(sourceNode, targetNode);
      
      relationshipMap.set(key, {
        id: key,
        sourceColumn: {
          table: sourceNode.parentId || '',
          column: sourceNode.name,
          type: sourceNode.dataType || DataType.STRING
        },
        targetColumn: {
          table: targetNode.parentId || '',
          column: targetNode.name,
          type: targetNode.dataType || DataType.STRING
        },
        graphRelationship: edge.relationshipType,
        graphConfidence: edge.confidence,
        correlationValue: edge.correlationCoefficient,
        pipelineJoin: false,
        joinVotingMethods: [],
        joinConfidence: 0,
        userConfirmed: false,
        unifiedConfidence: edge.confidence,
        unifiedType: 'potential_link'
      });
    }
    
    // =======================================================================
    // Step 2: Overlay Pipeline Join Information
    // =======================================================================
    
    if (pipelineReport) {
      for (const join of pipelineReport.joinPlan) {
        const key = `${join.leftTable}:${join.leftKey}::${join.rightTable}:${join.rightKey}`;
        const reverseKey = `${join.rightTable}:${join.rightKey}::${join.leftTable}:${join.leftKey}`;
        
        const existing = relationshipMap.get(key) || relationshipMap.get(reverseKey);
        
        if (existing) {
          // Enrich existing relationship
          existing.pipelineJoin = true;
          existing.joinConfidence = join.confidence;
          existing.joinVotingMethods = this.extractVotingMethods(join.reasoning);
          
          // Boost confidence if both systems agree
          existing.unifiedConfidence = this.combineConfidences(
            existing.graphConfidence,
            existing.joinConfidence,
            false
          );
          existing.unifiedType = this.determineRelationType(existing.unifiedConfidence, false);
        } else {
          // Add new relationship from pipeline
          const leftTable = tables.find(t => t.id === join.leftTable);
          const rightTable = tables.find(t => t.id === join.rightTable);
          const leftCol = leftTable?.columns.find(c => c.name === join.leftKey);
          const rightCol = rightTable?.columns.find(c => c.name === join.rightKey);
          
          relationshipMap.set(key, {
            id: key,
            sourceColumn: {
              table: join.leftTable,
              column: join.leftKey,
              type: leftCol?.type || DataType.STRING
            },
            targetColumn: {
              table: join.rightTable,
              column: join.rightKey,
              type: rightCol?.type || DataType.STRING
            },
            graphRelationship: 'JOINS_ON',
            graphConfidence: 0,
            pipelineJoin: true,
            joinVotingMethods: this.extractVotingMethods(join.reasoning),
            joinConfidence: join.confidence,
            userConfirmed: false,
            unifiedConfidence: join.confidence,
            unifiedType: this.determineRelationType(join.confidence, false)
          });
        }
      }
    }
    
    // =======================================================================
    // Step 3: Overlay User-Confirmed Mappings
    // =======================================================================
    
    for (const mapping of this.userMappings) {
      if (!mapping.isConfirmed) continue;
      
      // Find source and target columns
      for (const table of tables) {
        const sourceCol = table.columns.find(c => c.id === mapping.sourceColumnId);
        if (sourceCol) {
          // Try to find a matching relationship
          for (const [key, rel] of relationshipMap) {
            if (rel.sourceColumn.column === sourceCol.name || rel.targetColumn.column === sourceCol.name) {
              rel.userConfirmed = true;
              rel.userMappingId = mapping.id;
              rel.unifiedConfidence = this.combineConfidences(
                rel.graphConfidence,
                rel.joinConfidence,
                true
              );
              rel.unifiedType = 'exact_match';
            }
          }
        }
      }
    }
    
    // =======================================================================
    // Step 4: Generate recommendations for weak relationships
    // =======================================================================
    
    for (const rel of relationshipMap.values()) {
      if (rel.unifiedConfidence < 0.5 && !rel.userConfirmed) {
        rel.recommendation = `Low confidence (${(rel.unifiedConfidence * 100).toFixed(0)}%). Consider manual verification or additional data.`;
      } else if (rel.unifiedConfidence >= 0.8 && !rel.userConfirmed) {
        rel.recommendation = `High confidence match. Consider confirming to lock this relationship.`;
      }
    }
    
    this.enrichedRelationships = Array.from(relationshipMap.values())
      .sort((a, b) => b.unifiedConfidence - a.unifiedConfidence);
  }
  
  /**
   * Generate unified insights from all systems
   */
  private generateUnifiedInsights(tables: TableDef[], pipelineReport?: PipelineReport): void {
    // =======================================================================
    // INSIGHT 1: Join Key Discovery
    // =======================================================================
    
    if (pipelineReport && pipelineReport.joinPlan.length > 0) {
      const highConfJoins = pipelineReport.joinPlan.filter(j => j.confidence > 0.7);
      const lowConfJoins = pipelineReport.joinPlan.filter(j => j.confidence <= 0.7);
      
      if (highConfJoins.length > 0) {
        this.insights.push({
          id: 'insight_join_high',
          category: 'join',
          severity: 'success',
          title: `${highConfJoins.length} High-Confidence Join Keys Detected`,
          description: `The system detected ${highConfJoins.length} join keys with >70% confidence using multi-method voting.`,
          affectedEntities: {
            columns: highConfJoins.map(j => `${j.leftKey} ↔ ${j.rightKey}`)
          },
          suggestedAction: 'Review and confirm these joins in the Pipeline Editor.',
          confidence: Math.max(...highConfJoins.map(j => j.confidence)),
          sources: ['pipeline', 'knowledge_graph']
        });
      }
      
      if (lowConfJoins.length > 0) {
        this.insights.push({
          id: 'insight_join_low',
          category: 'join',
          severity: 'warning',
          title: `${lowConfJoins.length} Low-Confidence Joins Need Review`,
          description: `Some detected joins have low confidence. Manual review recommended.`,
          affectedEntities: {
            columns: lowConfJoins.map(j => `${j.leftKey} ↔ ${j.rightKey}`)
          },
          suggestedAction: 'Use the Interactive Pipeline Editor to verify or add manual joins.',
          confidence: Math.max(...lowConfJoins.map(j => j.confidence)),
          sources: ['pipeline']
        });
      }
    }
    
    // =======================================================================
    // INSIGHT 2: Quality Issues
    // =======================================================================
    
    if (this.knowledgeGraph?.qualitySummary) {
      const quality = this.knowledgeGraph.qualitySummary;
      
      if (quality.completeness < 0.8) {
        this.insights.push({
          id: 'insight_quality_completeness',
          category: 'quality',
          severity: quality.completeness < 0.5 ? 'critical' : 'warning',
          title: `Data Completeness Issue: ${(quality.completeness * 100).toFixed(0)}%`,
          description: `Multiple columns have missing values. This may affect join and mapping accuracy.`,
          affectedEntities: {},
          suggestedAction: 'Enable null handling in pipeline options or clean source data.',
          confidence: 1,
          sources: ['knowledge_graph', 'statistics']
        });
      }
      
      if (quality.issueCount > 5) {
        this.insights.push({
          id: 'insight_quality_issues',
          category: 'quality',
          severity: 'warning',
          title: `${quality.issueCount} Data Quality Issues Found`,
          description: `The Knowledge Graph detected ${quality.issueCount} quality issues across your data.`,
          affectedEntities: {},
          suggestedAction: 'View Quality Dashboard for detailed breakdown.',
          confidence: 1,
          sources: ['knowledge_graph']
        });
      }
    }
    
    // =======================================================================
    // INSIGHT 3: Unmapped Columns
    // =======================================================================
    
    if (pipelineReport) {
      if (pipelineReport.unmappedSourceColumns.length > 0) {
        this.insights.push({
          id: 'insight_unmapped_source',
          category: 'mapping',
          severity: pipelineReport.unmappedSourceColumns.length > 10 ? 'warning' : 'info',
          title: `${pipelineReport.unmappedSourceColumns.length} Source Columns Not Mapped`,
          description: `These columns have no matching target column in the selected schema.`,
          affectedEntities: {
            columns: pipelineReport.unmappedSourceColumns.slice(0, 10)
          },
          suggestedAction: 'Add manual mappings or select a different target schema.',
          confidence: 1,
          sources: ['pipeline']
        });
      }
      
      if (pipelineReport.unmappedTargetColumns.length > 0) {
        this.insights.push({
          id: 'insight_unmapped_target',
          category: 'mapping',
          severity: 'warning',
          title: `${pipelineReport.unmappedTargetColumns.length} Target Columns Without Data`,
          description: `These target schema columns have no source data mapped to them.`,
          affectedEntities: {
            columns: pipelineReport.unmappedTargetColumns
          },
          suggestedAction: 'Add manual mappings or these columns will be null in output.',
          confidence: 1,
          sources: ['pipeline']
        });
      }
    }
    
    // =======================================================================
    // INSIGHT 4: User Mapping Coverage
    // =======================================================================
    
    const confirmedMappings = this.userMappings.filter(m => m.isConfirmed);
    if (confirmedMappings.length > 0) {
      const avgConfidence = confirmedMappings.reduce((sum, m) => sum + m.confidence, 0) / confirmedMappings.length;
      
      this.insights.push({
        id: 'insight_user_mappings',
        category: 'mapping',
        severity: 'success',
        title: `${confirmedMappings.length} User-Confirmed Mappings Applied`,
        description: `Your confirmed mappings are being used with ${(avgConfidence * 100).toFixed(0)}% average confidence.`,
        affectedEntities: {},
        confidence: avgConfidence,
        sources: ['user']
      });
    }
    
    // =======================================================================
    // INSIGHT 5: Asset Hierarchy
    // =======================================================================
    
    if (this.knowledgeGraph?.assetHierarchy) {
      const hierarchy = this.knowledgeGraph.assetHierarchy;
      this.insights.push({
        id: 'insight_hierarchy',
        category: 'pattern',
        severity: 'info',
        title: `Asset Hierarchy Detected: ${hierarchy.assetTypes.length} Levels`,
        description: `Detected ${hierarchy.totalAssets} assets across ${hierarchy.assetTypes.join(' → ')} hierarchy.`,
        affectedEntities: {},
        confidence: 0.85,
        sources: ['knowledge_graph'],
        metadata: {
          assetTypes: hierarchy.assetTypes,
          maxDepth: hierarchy.maxDepth
        }
      });
    }
    
    // =======================================================================
    // INSIGHT 6: Time Series Detection
    // =======================================================================
    
    if (this.knowledgeGraph?.timeSeriesAnalysis && this.knowledgeGraph.timeSeriesAnalysis.size > 0) {
      const tsCount = this.knowledgeGraph.timeSeriesAnalysis.size;
      const frequencies = new Set<string>();
      this.knowledgeGraph.timeSeriesAnalysis.forEach(ts => frequencies.add(ts.frequency));
      
      this.insights.push({
        id: 'insight_timeseries',
        category: 'pattern',
        severity: 'info',
        title: `${tsCount} Time Series Detected`,
        description: `Found ${tsCount} time-based columns with frequencies: ${Array.from(frequencies).join(', ')}.`,
        affectedEntities: {},
        confidence: 0.9,
        sources: ['knowledge_graph'],
        metadata: {
          count: tsCount,
          frequencies: Array.from(frequencies)
        }
      });
    }
    
    // =======================================================================
    // INSIGHT 7: Strong Correlations
    // =======================================================================
    
    let strongCorrelationCount = 0;
    this.tableMetadata.forEach(meta => {
      strongCorrelationCount += meta.correlations?.strongCorrelations?.length || 0;
    });
    
    if (strongCorrelationCount > 0) {
      this.insights.push({
        id: 'insight_correlations',
        category: 'pattern',
        severity: 'info',
        title: `${strongCorrelationCount} Strong Correlations Detected`,
        description: `These column pairs have >50% correlation and may indicate relationships.`,
        affectedEntities: {},
        suggestedAction: 'View Knowledge Graph to explore correlations.',
        confidence: 0.8,
        sources: ['statistics', 'knowledge_graph']
      });
    }
    
    // Sort insights by severity
    const severityOrder = { critical: 0, warning: 1, success: 2, info: 3 };
    this.insights.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);
  }
  
  /**
   * Detect patterns that span multiple systems
   */
  private detectCrossSystemPatterns(
    tables: TableDef[],
    dataMap: Map<string, Record<string, any>[]>
  ): IntegratedAnalyticsResult['crossSystemPatterns'] {
    const patterns: IntegratedAnalyticsResult['crossSystemPatterns'] = {
      timeSeriesCorrelations: [],
      hierarchyMismatches: [],
      duplicatePatterns: [],
      anomalies: []
    };
    
    // =======================================================================
    // Pattern 1: Detect duplicate column patterns across tables
    // =======================================================================
    
    const columnPatterns = new Map<string, { tables: string[], columns: string[] }>();
    
    for (const table of tables) {
      for (const col of table.columns) {
        const pattern = this.extractColumnPattern(col.name);
        if (pattern) {
          if (!columnPatterns.has(pattern)) {
            columnPatterns.set(pattern, { tables: [], columns: [] });
          }
          columnPatterns.get(pattern)!.tables.push(table.name);
          columnPatterns.get(pattern)!.columns.push(col.name);
        }
      }
    }
    
    columnPatterns.forEach((info, pattern) => {
      if (info.tables.length > 1) {
        patterns.duplicatePatterns.push({
          pattern,
          tables: [...new Set(info.tables)],
          columns: [...new Set(info.columns)]
        });
      }
    });
    
    // =======================================================================
    // Pattern 2: Detect anomalies in data distributions
    // =======================================================================
    
    this.tableMetadata.forEach((meta, tableId) => {
      for (const col of meta.columns) {
        // Check for unusual null patterns
        if (col.quality.nullPercentage > 50 && col.quality.nullPercentage < 100) {
          patterns.anomalies.push({
            type: 'high_null_rate',
            column: `${meta.tableName}.${col.columnName}`,
            description: `${col.quality.nullPercentage.toFixed(1)}% null values - may indicate data quality issue`,
            severity: 'warning'
          });
        }
        
        // Check for unusual cardinality
        if (col.categorical && col.categorical.uniqueCount === 1) {
          patterns.anomalies.push({
            type: 'constant_column',
            column: `${meta.tableName}.${col.columnName}`,
            description: 'Column has only one unique value - may not be useful for analysis',
            severity: 'info'
          });
        }
        
        // Check for potential ID columns with non-unique values
        const colNameLower = col.columnName.toLowerCase();
        if ((colNameLower.includes('id') || colNameLower.endsWith('_id')) && 
            col.categorical && 
            col.categorical.uniqueRatio < 0.5) {
          patterns.anomalies.push({
            type: 'non_unique_id',
            column: `${meta.tableName}.${col.columnName}`,
            description: `ID-like column has ${(col.categorical.uniqueRatio * 100).toFixed(0)}% uniqueness - verify data integrity`,
            severity: 'warning'
          });
        }
      }
    });
    
    return patterns;
  }
  
  /**
   * Calculate unified quality score across all systems
   */
  private calculateUnifiedQuality(pipelineReport?: PipelineReport): IntegratedAnalyticsResult['unifiedQuality'] {
    let dataCompleteness = 0;
    let totalColumns = 0;
    
    this.tableMetadata.forEach(meta => {
      meta.columns.forEach(col => {
        dataCompleteness += col.quality.completeness;
        totalColumns++;
      });
    });
    
    dataCompleteness = totalColumns > 0 ? dataCompleteness / totalColumns : 0;
    
    // Relationship coverage
    const totalPossibleRelations = this.tableMetadata.size * (this.tableMetadata.size - 1) / 2 * 10; // rough estimate
    const detectedRelations = this.enrichedRelationships.length;
    const relationshipCoverage = Math.min(detectedRelations / Math.max(totalPossibleRelations, 1), 1);
    
    // Mapping confidence
    const mappingConfidences = this.enrichedRelationships.map(r => r.unifiedConfidence);
    const mappingConfidence = mappingConfidences.length > 0 
      ? mappingConfidences.reduce((a, b) => a + b, 0) / mappingConfidences.length 
      : 0;
    
    // Overall score
    const overallScore = (
      dataCompleteness * 0.4 +
      relationshipCoverage * 0.2 +
      mappingConfidence * 0.3 +
      (pipelineReport?.summary.overallConfidence || 0.5) * 0.1
    );
    
    // Generate recommendations
    const recommendations: string[] = [];
    
    if (dataCompleteness < 0.8) {
      recommendations.push('Enable null handling to improve data completeness');
    }
    if (mappingConfidence < 0.7) {
      recommendations.push('Review and confirm low-confidence mappings manually');
    }
    if (this.insights.filter(i => i.severity === 'warning' || i.severity === 'critical').length > 3) {
      recommendations.push('Address quality issues in the Quality Dashboard');
    }
    if (this.userMappings.filter(m => m.isConfirmed).length === 0) {
      recommendations.push('Confirm high-confidence mappings to improve accuracy');
    }
    
    return {
      overallScore,
      dataCompleteness,
      relationshipCoverage,
      mappingConfidence,
      anomalyCount: this.insights.filter(i => i.category === 'anomaly').length,
      recommendations
    };
  }
  
  /**
   * Generate smart recommendations based on all available data
   */
  generateSmartRecommendations(): SmartRecommendation[] {
    const recommendations: SmartRecommendation[] = [];
    
    // Recommendation 1: Suggest missing joins
    const potentialJoins = this.enrichedRelationships.filter(r => 
      !r.pipelineJoin && 
      r.graphRelationship === 'CORRELATES' && 
      r.correlationValue && 
      Math.abs(r.correlationValue) > 0.7
    );
    
    if (potentialJoins.length > 0) {
      recommendations.push({
        id: 'rec_potential_joins',
        type: 'join_key',
        priority: 'high',
        title: 'Potential Join Keys Detected',
        description: `${potentialJoins.length} column pairs with high correlation may be join keys.`,
        rationale: [
          'High correlation (>70%) often indicates related data',
          'Knowledge Graph detected semantic relationship',
          'Pipeline did not automatically detect as join key'
        ],
        suggestedAction: {
          actionType: 'add_join',
          parameters: {
            pairs: potentialJoins.slice(0, 5).map(p => ({
              left: `${p.sourceColumn.table}.${p.sourceColumn.column}`,
              right: `${p.targetColumn.table}.${p.targetColumn.column}`
            }))
          }
        },
        expectedImpact: {
          metric: 'data_integration',
          improvement: 0.2,
          description: 'May improve row matching by 20%'
        },
        sources: ['knowledge_graph', 'statistics']
      });
    }
    
    // Recommendation 2: Suggest cleaning rules
    const highNullColumns: string[] = [];
    this.tableMetadata.forEach((meta) => {
      meta.columns.forEach(col => {
        if (col.quality.nullPercentage > 20 && col.quality.nullPercentage < 80) {
          highNullColumns.push(`${meta.tableName}.${col.columnName}`);
        }
      });
    });
    
    if (highNullColumns.length > 0) {
      recommendations.push({
        id: 'rec_null_handling',
        type: 'cleaning',
        priority: 'medium',
        title: 'Enable Null Value Handling',
        description: `${highNullColumns.length} columns have 20-80% null values.`,
        rationale: [
          'Partial null values can be filled intelligently',
          'Numeric columns can use mean/zero filling',
          'Improves downstream analysis quality'
        ],
        suggestedAction: {
          actionType: 'enable_option',
          parameters: {
            option: 'fillNulls',
            value: 'mean'
          }
        },
        expectedImpact: {
          metric: 'completeness',
          improvement: 0.15,
          description: 'May improve completeness by 15%'
        },
        sources: ['statistics']
      });
    }
    
    // Recommendation 3: Suggest confirming mappings
    const highConfidenceUnconfirmed = this.enrichedRelationships.filter(r =>
      r.unifiedConfidence > 0.8 && !r.userConfirmed
    );
    
    if (highConfidenceUnconfirmed.length > 0) {
      recommendations.push({
        id: 'rec_confirm_mappings',
        type: 'mapping',
        priority: 'low',
        title: 'Confirm High-Confidence Mappings',
        description: `${highConfidenceUnconfirmed.length} mappings have >80% confidence but are not confirmed.`,
        rationale: [
          'User confirmation locks mappings and improves reliability',
          'Confirmed mappings are prioritized in pipeline execution',
          'Helps build institutional knowledge'
        ],
        suggestedAction: {
          actionType: 'confirm_mappings',
          parameters: {
            count: highConfidenceUnconfirmed.length
          }
        },
        expectedImpact: {
          metric: 'reliability',
          improvement: 0.1,
          description: 'Improves mapping reliability'
        },
        sources: ['pipeline', 'knowledge_graph', 'user']
      });
    }
    
    return recommendations.sort((a, b) => {
      const priorityOrder = { high: 0, medium: 1, low: 2 };
      return priorityOrder[a.priority] - priorityOrder[b.priority];
    });
  }
  
  // =========================================================================
  // HELPER METHODS
  // =========================================================================
  
  private makeRelationshipKey(source: EnhancedGraphNode, target: EnhancedGraphNode): string {
    return `${source.parentId || ''}:${source.name}::${target.parentId || ''}:${target.name}`;
  }
  
  private extractVotingMethods(reasoning: string): string[] {
    const methods: string[] = [];
    if (reasoning.includes('PATTERN')) methods.push('PATTERN');
    if (reasoning.includes('ALIAS')) methods.push('ALIAS');
    if (reasoning.includes('CONTENT')) methods.push('CONTENT');
    if (reasoning.includes('STATISTICS') || reasoning.includes('STATS')) methods.push('STATISTICS');
    if (reasoning.includes('CARDINALITY') || reasoning.includes('CARD')) methods.push('CARDINALITY');
    if (reasoning.includes('LLM') || reasoning.includes('SEMANTIC')) methods.push('SEMANTIC');
    if (reasoning.includes('Knowledge Map')) methods.push('KNOWLEDGE_MAP');
    return methods;
  }
  
  private combineConfidences(graph: number, pipeline: number, userConfirmed: boolean): number {
    if (userConfirmed) return 0.99;
    
    // Weighted combination with agreement bonus
    const combined = (graph * 0.4) + (pipeline * 0.4);
    const agreementBonus = (graph > 0.5 && pipeline > 0.5) ? 0.15 : 0;
    
    return Math.min(combined + agreementBonus + 0.05, 0.98);
  }
  
  private determineRelationType(confidence: number, userConfirmed: boolean): EnrichedRelationship['unifiedType'] {
    if (userConfirmed || confidence >= 0.9) return 'exact_match';
    if (confidence >= 0.7) return 'strong_relation';
    if (confidence >= 0.4) return 'potential_link';
    return 'weak_signal';
  }
  
  private extractColumnPattern(name: string): string | null {
    const normalized = name.toLowerCase().replace(/[_\-\s]+/g, '');
    
    // Common patterns
    const patterns = [
      { regex: /well|wellbore|uwi|api/, pattern: 'well_identifier' },
      { regex: /date|time|stamp/, pattern: 'datetime' },
      { regex: /formation|zone|reservoir/, pattern: 'formation' },
      { regex: /pressure|psia|bara/, pattern: 'pressure' },
      { regex: /rate|volume|production/, pattern: 'production' },
      { regex: /temperature|temp/, pattern: 'temperature' },
      { regex: /depth|tvd|md/, pattern: 'depth' }
    ];
    
    for (const p of patterns) {
      if (p.regex.test(normalized)) return p.pattern;
    }
    
    return null;
  }

  // =========================================================================
  // BACKEND ANALYTICS HELPERS
  // =========================================================================

  /**
   * Run heavy analytics on backend (statistics, correlations)
   */
  private async runBackendAnalytics(
    tables: TableDef[],
    rawData: Map<string, any[][]>
  ): Promise<AnalyticsResponse | null> {
    try {
      // Prepare data for backend
      const backendTables = tables.map(t => ({
        id: t.id,
        headers: t.columns.map(c => c.name),
        rows: rawData.get(t.id) || []
      }));

      // Get statistics
      const statsResult = await runAnalyticsViaBackend(backendTables, 'statistics');
      if (statsResult) {
        console.log(`[IntegratedAnalytics] Backend statistics in ${statsResult.execution_time_ms}ms`);
      }

      // Get correlations
      const corrResult = await runAnalyticsViaBackend(backendTables, 'correlations');
      if (corrResult) {
        console.log(`[IntegratedAnalytics] Backend correlations in ${corrResult.execution_time_ms}ms`);
      }

      // Combine results
      return {
        results: {
          ...(statsResult?.results || {}),
          ...(corrResult?.results || {})
        },
        execution_time_ms: (statsResult?.execution_time_ms || 0) + (corrResult?.execution_time_ms || 0)
      };
    } catch (error) {
      console.warn('[IntegratedAnalytics] Backend analytics failed:', error);
      return null;
    }
  }

  /**
   * Merge backend analytics results into local metadata
   * Uses the backend stats to enhance insights, but lets local metadata service
   * handle the detailed ColumnMetadata structure
   */
  private mergeBackendAnalytics(
    tables: TableDef[],
    analytics: AnalyticsResponse
  ): void {
    const tableStats = analytics.results.tableStatistics || {};
    const correlations = analytics.results.correlations || [];

    // Store backend results for use in insights
    // Don't try to create full TableMetadata - that's done by local generateMetadata
    console.log('[IntegratedAnalytics] Backend stats received for tables:', Object.keys(tableStats));
    console.log('[IntegratedAnalytics] Backend correlations:', correlations.length);

    // We'll use the backend stats to enhance insights generation
    // The local metadata will be generated separately with proper structure
    (this as any)._backendStats = tableStats;
    (this as any)._backendCorrelations = correlations;
  }
}

// Singleton instance
export const integratedAnalyticsEngine = new IntegratedAnalyticsEngine();

/**
 * Quick function to run integrated analysis
 */
export async function runIntegratedAnalysis(
  tables: TableDef[],
  rawData: Map<string, any[][]>,
  userMappings?: Mapping[],
  targetSchema?: TableDef
): Promise<IntegratedAnalyticsResult> {
  const engine = new IntegratedAnalyticsEngine();
  return engine.runIntegratedAnalysis(tables, rawData, userMappings, targetSchema);
}
