/**
 * Declarative Pipeline Service
 * 
 * Generates concept-aware, ontology-driven pipeline specifications
 * that can be compiled to PySpark, SQL, or other targets.
 * 
 * Architecture:
 *   Mapping Results + KG Context → DeclarativePipelineSpec (JSON)
 *                                          ↓
 *                                  Pipeline Compiler
 *                                          ↓
 *                              PySpark / SQL / dbt code
 *                                          ↓
 *                                  Backend Execution
 *                                          ↓
 *                              Lineage → KG Update
 */

import { Mapping, TableDef, ColumnDef, DataType } from '../types';
import { 
  EnhancedKnowledgeGraph, 
  EnhancedGraphNode, 
  TableOntology, 
  TableGrain,
  CORE_CONCEPTS,
  DomainConcept 
} from './enterpriseKnowledgeGraph';
import { schemaRegistry, SchemaDefinition, ColumnMetadata } from './schemaRegistry';

// ============================================================================
// TYPES: Declarative Pipeline Specification
// ============================================================================

/**
 * Unit conversion specification
 */
export interface UnitConversion {
  from: string;           // Source unit (e.g., 'm3', 'bara', 'celsius')
  to: string;             // Target unit (e.g., 'stb', 'psia', 'fahrenheit')
  factor?: number;        // Multiplication factor
  formula?: string;       // Custom formula if not simple multiplication
}

/**
 * Aggregation rule for grain transformations
 */
export type AggregationRule = 'SUM' | 'AVG' | 'MIN' | 'MAX' | 'FIRST' | 'LAST' | 'COUNT' | 'COUNT_DISTINCT';

/**
 * Transformation logic type
 */
export type TransformLogic = 
  | 'direct'              // Pass through as-is
  | 'normalize_string'    // Trim, lowercase, remove special chars
  | 'parse_date'          // Convert string to date
  | 'parse_number'        // Convert string to numeric
  | 'coalesce'            // Fill nulls with default
  | 'cast'                // Type cast
  | 'unit_convert'        // Apply unit conversion
  | 'custom_expression';  // Custom SQL/Spark expression

/**
 * Validation rule type
 */
export type ValidationRule = 
  | 'mustBePositive'
  | 'mustBeNonNull'
  | 'mustBeNonNegative'
  | 'mustBeInRange'
  | 'mustMatchPattern'
  | 'mustBeUnique'
  | 'mustExistIn'         // Foreign key check
  | 'mustMatchGrain';     // Grain consistency check

/**
 * Column transformation specification
 */
export interface ColumnTransform {
  // Target
  targetColumn: string;
  targetType: DataType;
  
  // Source
  sourceTable: string;
  sourceColumn: string;
  
  // Semantics
  conceptId?: string;           // Domain concept (e.g., 'oil_volume', 'bhp')
  conceptName?: string;         // Human-readable concept name
  conceptFamily?: string;       // Concept family (rate, volume, pressure, etc.)
  
  // Transformation
  logic: TransformLogic;
  unitConversion?: UnitConversion;
  expression?: string;          // Custom expression for complex transforms
  defaultValue?: any;           // Default for nulls
  aggregationRule?: AggregationRule;  // For grain changes
  
  // Metadata
  confidence: number;           // Mapping confidence (0-1)
  derivedFrom: string;          // 'mapping_engine' | 'kg_relationship' | 'user_confirmed'
  reasoning?: string;           // Why this mapping was chosen
}

/**
 * Join specification
 */
export interface JoinSpec {
  leftTable: string;
  rightTable: string;
  joinType: 'inner' | 'left' | 'right' | 'outer' | 'cross';
  
  // Join keys (concept-aware)
  on: {
    leftColumn: string;
    rightColumn: string;
    conceptId?: string;        // e.g., 'entity_identifier' ensures semantic join
  }[];
  
  // Metadata
  confidence: number;
  derivedFrom?: string;         // KG relationship ID or 'auto_detected'
  reasoning?: string;
}

/**
 * Validation specification
 */
export interface ValidationSpec {
  column: string;
  rule: ValidationRule;
  conceptId?: string;           // Concept-derived validation
  params?: {
    min?: number;
    max?: number;
    pattern?: string;
    referenceTable?: string;
    referenceColumn?: string;
    allowedValues?: any[];
  };
  severity: 'error' | 'warning';
  message?: string;
}

/**
 * Aggregation specification for grain transformations
 */
export interface AggregationSpec {
  // Group by columns (typically time + dimension keys)
  groupBy: string[];
  
  // Per-column aggregation rules
  columnRules: Record<string, AggregationRule>;
  
  // Grain transformation direction
  sourceGrain: TableGrain;
  targetGrain: TableGrain;
}

/**
 * Lineage metadata
 */
export interface LineageMetadata {
  sourceFiles: string[];
  sourceTables: string[];
  mappingEngineVersion: string;
  kgVersion: string;
  generatedAt: string;
  generatedBy: string;
  checksum?: string;            // For versioning
}

/**
 * The main declarative pipeline specification
 * This is what gets stored as JSON and sent to the backend
 */
export interface DeclarativePipelineSpec {
  // === Identification ===
  id: string;
  name: string;
  description?: string;
  version: string;
  
  // === Target Schema ===
  targetTable: string;
  targetSchema: string;
  tableOntology: TableOntology;
  grain: TableGrain;
  
  // === Source Tables ===
  sourceTables: {
    id: string;
    name: string;
    path?: string;              // File path or table reference
    format: 'csv' | 'parquet' | 'delta' | 'json' | 'table';
    tableOntology?: TableOntology;
    grain?: TableGrain;
    rowCountEstimate?: number;
  }[];
  
  // === Joins ===
  joins: JoinSpec[];
  
  // === Column Transformations ===
  transformations: ColumnTransform[];
  
  // === Validations ===
  validations: ValidationSpec[];
  
  // === Aggregation (if grain change needed) ===
  aggregation?: AggregationSpec;
  
  // === Data Quality Rules ===
  qualityRules?: {
    deduplicateBy?: string[];
    filterCondition?: string;   // WHERE clause
    sortBy?: { column: string; order: 'asc' | 'desc' }[];
    limit?: number;
  };
  
  // === Execution Hints ===
  executionHints?: {
    partitionBy?: string[];
    cacheIntermediates?: boolean;
    broadcastTables?: string[];  // Small tables to broadcast in Spark
    parallelism?: number;
  };
  
  // === Lineage ===
  lineage: LineageMetadata;
}

// ============================================================================
// UNIT CONVERSION CATALOG
// ============================================================================

/**
 * Standard unit conversions for Oil & Gas domain
 */
export const UNIT_CONVERSIONS: Record<string, UnitConversion> = {
  // Volume
  'm3_to_stb': { from: 'm3', to: 'stb', factor: 6.28981 },
  'stb_to_m3': { from: 'stb', to: 'm3', factor: 0.158987 },
  'sm3_to_mscf': { from: 'sm3', to: 'mscf', factor: 0.0353147 },
  'mscf_to_sm3': { from: 'mscf', to: 'sm3', factor: 28.3168 },
  
  // Pressure
  'bara_to_psia': { from: 'bara', to: 'psia', factor: 14.5038 },
  'bar_to_psia': { from: 'bar', to: 'psia', factor: 14.5038 },
  'psia_to_bara': { from: 'psia', to: 'bara', factor: 0.0689476 },
  'kpa_to_psia': { from: 'kpa', to: 'psia', factor: 0.145038 },
  'mpa_to_psia': { from: 'mpa', to: 'psia', factor: 145.038 },
  
  // Temperature
  'celsius_to_fahrenheit': { from: 'celsius', to: 'fahrenheit', formula: '(value * 9/5) + 32' },
  'fahrenheit_to_celsius': { from: 'fahrenheit', to: 'celsius', formula: '(value - 32) * 5/9' },
  'kelvin_to_fahrenheit': { from: 'kelvin', to: 'fahrenheit', formula: '(value - 273.15) * 9/5 + 32' },
  
  // Length
  'm_to_ft': { from: 'm', to: 'ft', factor: 3.28084 },
  'ft_to_m': { from: 'ft', to: 'm', factor: 0.3048 },
  'km_to_miles': { from: 'km', to: 'miles', factor: 0.621371 },
  
  // Permeability
  'md_to_d': { from: 'md', to: 'd', factor: 0.001 },
  'd_to_md': { from: 'd', to: 'md', factor: 1000 },
  
  // Flow rate
  'm3d_to_stbd': { from: 'm3/d', to: 'stb/d', factor: 6.28981 },
  'sm3d_to_mscfd': { from: 'sm3/d', to: 'mscf/d', factor: 0.0353147 },
};

/**
 * Detect unit conversion needed between source and target columns
 */
export function detectUnitConversion(
  sourceColumn: string,
  targetColumn: string,
  sourceUnit?: string,
  targetUnit?: string
): UnitConversion | null {
  const srcName = sourceColumn.toLowerCase();
  const tgtName = targetColumn.toLowerCase();
  
  // Try explicit units first
  if (sourceUnit && targetUnit) {
    const key = `${sourceUnit.toLowerCase()}_to_${targetUnit.toLowerCase()}`;
    if (UNIT_CONVERSIONS[key]) {
      return UNIT_CONVERSIONS[key];
    }
  }
  
  // Infer from column names
  const unitPatterns: [RegExp, RegExp, string][] = [
    // Volume: m3 → stb
    [/_(m3|sm3)$|^(m3|sm3)_/i, /_(stb|bbl)$|^(stb|bbl)_/i, 'm3_to_stb'],
    [/_(stb|bbl)$|^(stb|bbl)_/i, /_(m3|sm3)$|^(m3|sm3)_/i, 'stb_to_m3'],
    
    // Gas: sm3 → mscf
    [/_(sm3)$|gas.*sm3/i, /_(mscf|mcf)$|gas.*mscf/i, 'sm3_to_mscf'],
    [/_(mscf|mcf)$|gas.*mscf/i, /_(sm3)$|gas.*sm3/i, 'mscf_to_sm3'],
    
    // Pressure: bara → psia
    [/_(bara|bar)$|pressure.*bar/i, /_(psia|psi)$|pressure.*psi/i, 'bara_to_psia'],
    [/_(psia|psi)$|pressure.*psi/i, /_(bara|bar)$|pressure.*bar/i, 'psia_to_bara'],
    
    // Temperature: celsius → fahrenheit
    [/_(c|celsius)$|temp.*c$/i, /_(f|fahrenheit)$|temp.*f$/i, 'celsius_to_fahrenheit'],
    [/_(f|fahrenheit)$|temp.*f$/i, /_(c|celsius)$|temp.*c$/i, 'fahrenheit_to_celsius'],
    
    // Length: m → ft
    [/_(m|meter|metres?)$/i, /_(ft|feet|foot)$/i, 'm_to_ft'],
    [/_(ft|feet|foot)$/i, /_(m|meter|metres?)$/i, 'ft_to_m'],
  ];
  
  for (const [srcPattern, tgtPattern, convKey] of unitPatterns) {
    if (srcPattern.test(srcName) && tgtPattern.test(tgtName)) {
      return UNIT_CONVERSIONS[convKey] || null;
    }
  }
  
  return null;
}

// ============================================================================
// CONCEPT-DERIVED VALIDATIONS
// ============================================================================

/**
 * Get validation rules based on concept
 */
export function getConceptValidations(conceptId: string): ValidationSpec[] {
  const validations: ValidationSpec[] = [];
  
  const concept = CORE_CONCEPTS.find(c => c.id === conceptId);
  if (!concept) return validations;
  
  // Rate/volume concepts must be non-negative
  if (['rate', 'volume', 'production_rate'].includes(concept.family)) {
    validations.push({
      column: '', // Will be filled by caller
      rule: 'mustBeNonNegative',
      conceptId,
      severity: 'error',
      message: `${concept.name} cannot be negative`
    });
  }
  
  // Pressure must be positive
  if (concept.family === 'pressure') {
    validations.push({
      column: '',
      rule: 'mustBePositive',
      conceptId,
      severity: 'error',
      message: `${concept.name} must be positive`
    });
  }
  
  // Ratio/percentage must be in range
  if (['ratio', 'allocation_factor', 'watercut'].includes(concept.family)) {
    validations.push({
      column: '',
      rule: 'mustBeInRange',
      conceptId,
      params: { min: 0, max: 1 },
      severity: 'warning',
      message: `${concept.name} should be between 0 and 1`
    });
  }
  
  // Identifiers must be non-null
  if (concept.family === 'identifier') {
    validations.push({
      column: '',
      rule: 'mustBeNonNull',
      conceptId,
      severity: 'error',
      message: `${concept.name} cannot be null`
    });
  }
  
  // Permeability must be positive
  if (concept.family === 'permeability') {
    validations.push({
      column: '',
      rule: 'mustBePositive',
      conceptId,
      severity: 'error',
      message: `${concept.name} must be positive`
    });
  }
  
  return validations;
}

// ============================================================================
// DECLARATIVE PIPELINE GENERATOR
// ============================================================================

export interface GeneratePipelineOptions {
  targetSchemaId: string;
  targetTableName?: string;
  targetTableDef?: TableDef;  // Optional: provide actual target TableDef for column ID lookup
  includeValidations?: boolean;
  includeQualityRules?: boolean;
  deduplicateBy?: string[];
  filterCondition?: string;
}

/**
 * Declarative Pipeline Generator Service
 * 
 * Takes mapping results + KG context and produces a DeclarativePipelineSpec
 */
export class DeclarativePipelineGenerator {
  
  /**
   * Generate a declarative pipeline spec from mapping results
   */
  generateSpec(
    sourceTables: TableDef[],
    mappings: Mapping[],
    joinPlans: { leftTable: string; rightTable: string; leftKey: string; rightKey: string; confidence: number; reasoning?: string }[],
    knowledgeGraph: EnhancedKnowledgeGraph | null,
    options: GeneratePipelineOptions
  ): DeclarativePipelineSpec {
    
    const targetSchema = schemaRegistry.getSchema(options.targetSchemaId);
    if (!targetSchema) {
      throw new Error(`Target schema not found: ${options.targetSchemaId}`);
    }
    
    // Detect target table ontology and grain
    const targetOntology = this.detectTargetOntology(targetSchema, knowledgeGraph);
    const targetGrain = this.detectTargetGrain(targetSchema, knowledgeGraph);
    
    // Build source table specs
    const sourceTableSpecs = this.buildSourceTableSpecs(sourceTables, knowledgeGraph);
    
    // Build join specs
    const joinSpecs = this.buildJoinSpecs(joinPlans, sourceTables, knowledgeGraph);
    
    // Build column transformations
    const transformations = this.buildTransformations(
      mappings, 
      sourceTables, 
      targetSchema, 
      knowledgeGraph,
      options.targetTableDef
    );
    
    // Build validations
    const validations = options.includeValidations !== false
      ? this.buildValidations(transformations, targetSchema)
      : [];
    
    // Build aggregation spec if grain change needed
    const aggregation = this.buildAggregationSpec(
      sourceTableSpecs,
      targetGrain,
      transformations,
      targetSchema
    );
    
    // Build quality rules
    const qualityRules = options.includeQualityRules !== false
      ? this.buildQualityRules(options, targetSchema)
      : undefined;
    
    // Build lineage
    const lineage = this.buildLineage(sourceTables, mappings);
    
    const spec: DeclarativePipelineSpec = {
      id: `pipeline_${Date.now()}`,
      name: `${options.targetTableName || targetSchema.name}_pipeline`,
      description: `Auto-generated pipeline to populate ${targetSchema.name}`,
      version: '1.0.0',
      
      targetTable: options.targetTableName || targetSchema.name,
      targetSchema: options.targetSchemaId,
      tableOntology: targetOntology,
      grain: targetGrain,
      
      sourceTables: sourceTableSpecs,
      joins: joinSpecs,
      transformations,
      validations,
      aggregation,
      qualityRules,
      
      executionHints: {
        cacheIntermediates: sourceTables.length > 2,
        broadcastTables: sourceTableSpecs
          .filter(t => (t.rowCountEstimate || 0) < 10000)
          .map(t => t.id),
      },
      
      lineage,
    };
    
    return spec;
  }
  
  /**
   * Detect target table ontology from schema or KG
   */
  private detectTargetOntology(
    targetSchema: SchemaDefinition,
    kg: EnhancedKnowledgeGraph | null
  ): TableOntology {
    // Try to get from KG
    if (kg) {
      const tableNode = kg.nodes.find(
        n => n.type === 'table' && n.name.toLowerCase() === targetSchema.name.toLowerCase()
      );
      if (tableNode?.tableOntology) {
        return tableNode.tableOntology;
      }
    }
    
    // Infer from schema name and columns
    const name = targetSchema.name.toLowerCase();
    const colNames = Object.keys(targetSchema.columns).join(' ').toLowerCase();
    
    if (name.includes('production') || colNames.includes('oil_rate') || colNames.includes('gas_rate')) {
      return 'ProductionLevel';
    }
    if (name.includes('allocation') || colNames.includes('allocation_factor') || colNames.includes('mkw')) {
      return 'AllocationLevel';
    }
    if (name.includes('pta') || colNames.includes('kh') || colNames.includes('skin')) {
      return 'PTALevel';
    }
    if (name.includes('test') || colNames.includes('test_duration') || colNames.includes('test_type')) {
      return 'TestLevel';
    }
    if (name.includes('event') || colNames.includes('event_type')) {
      return 'EventLevel';
    }
    if (name.includes('formation') || colNames.includes('porosity') || colNames.includes('permeability')) {
      return 'ReservoirPropertyLevel';
    }
    if (name.includes('entity') || name.includes('dim_')) {
      return 'Dimension';
    }
    
    return 'Other';
  }
  
  /**
   * Detect target table grain from schema or KG
   */
  private detectTargetGrain(
    targetSchema: SchemaDefinition,
    kg: EnhancedKnowledgeGraph | null
  ): TableGrain {
    // Try to get from KG
    if (kg) {
      const tableNode = kg.nodes.find(
        n => n.type === 'table' && n.name.toLowerCase() === targetSchema.name.toLowerCase()
      );
      if (tableNode?.tableGrain) {
        return tableNode.tableGrain;
      }
    }
    
    // Use schema grain if defined
    if (targetSchema.grain) {
      if (targetSchema.grain.toLowerCase().includes('daily')) return 'Daily';
      if (targetSchema.grain.toLowerCase().includes('monthly')) return 'Monthly';
      if (targetSchema.grain.toLowerCase().includes('test')) return 'Test';
      if (targetSchema.grain.toLowerCase().includes('event')) return 'Event';
      if (targetSchema.grain.toLowerCase().includes('static')) return 'Static';
    }
    
    // Infer from schema name and columns
    const name = targetSchema.name.toLowerCase();
    const colNames = Object.keys(targetSchema.columns).map(c => c.toLowerCase());
    
    if (name.includes('daily') || colNames.some(c => c.includes('date_stamp') || c === 'date_d')) {
      return 'Daily';
    }
    if (name.includes('monthly') || colNames.some(c => c.includes('date_m') || c === 'month')) {
      return 'Monthly';
    }
    if (name.includes('test') || colNames.some(c => c.includes('test_id') || c.includes('test_date'))) {
      return 'Test';
    }
    if (name.includes('event') || colNames.some(c => c.includes('event_id') || c.includes('event_date'))) {
      return 'Event';
    }
    if (name.includes('info') || name.includes('master') || name.includes('dim_')) {
      return 'Static';
    }
    
    return 'Unknown';
  }
  
  /**
   * Build source table specifications
   */
  private buildSourceTableSpecs(
    sourceTables: TableDef[],
    kg: EnhancedKnowledgeGraph | null
  ): DeclarativePipelineSpec['sourceTables'] {
    return sourceTables.map(table => {
      // Try to get ontology/grain from KG
      let tableOntology: TableOntology | undefined;
      let grain: TableGrain | undefined;
      
      if (kg) {
        const tableNode = kg.nodes.find(
          n => n.type === 'table' && 
               (n.name === table.name || n.id.includes(table.id))
        );
        tableOntology = tableNode?.tableOntology;
        grain = tableNode?.tableGrain;
      }
      
      return {
        id: table.id,
        name: table.name,
        path: table.file?.name,
        format: 'csv' as const,
        tableOntology,
        grain,
        rowCountEstimate: table.rowCount || 0,
      };
    });
  }
  
  /**
   * Build join specifications
   */
  private buildJoinSpecs(
    joinPlans: { leftTable: string; rightTable: string; leftKey: string; rightKey: string; confidence: number; reasoning?: string }[],
    sourceTables: TableDef[],
    kg: EnhancedKnowledgeGraph | null
  ): JoinSpec[] {
    // Group joins by table pair to create composite keys
    const joinsByPair = new Map<string, typeof joinPlans>();
    
    for (const join of joinPlans) {
      const pairKey = `${join.leftTable}|${join.rightTable}`;
      if (!joinsByPair.has(pairKey)) {
        joinsByPair.set(pairKey, []);
      }
      joinsByPair.get(pairKey)!.push(join);
    }
    
    const joinSpecs: JoinSpec[] = [];
    
    for (const [pairKey, joins] of joinsByPair) {
      const [leftTableId, rightTableId] = pairKey.split('|');
      
      const leftTable = sourceTables.find(t => t.id === leftTableId);
      const rightTable = sourceTables.find(t => t.id === rightTableId);
      
      if (!leftTable || !rightTable) continue;
      
      // Build composite join keys
      const joinKeys = joins.map(j => {
        // Try to find concept for join key
        let conceptId: string | undefined;
        if (kg) {
          const leftColNode = kg.nodes.find(
            n => n.type === 'column' && n.name === j.leftKey
          );
          conceptId = leftColNode?.conceptId;
        }
        
        return {
          leftColumn: j.leftKey,
          rightColumn: j.rightKey,
          conceptId,
        };
      });
      
      // Average confidence across all keys
      const avgConfidence = joins.reduce((sum, j) => sum + j.confidence, 0) / joins.length;
      
      joinSpecs.push({
        leftTable: leftTable.name,
        rightTable: rightTable.name,
        joinType: 'left',  // Default to left join
        on: joinKeys,
        confidence: avgConfidence,
        derivedFrom: joins[0].reasoning?.includes('Knowledge Map') ? 'kg_relationship' : 'auto_detected',
        reasoning: joins.map(j => j.reasoning).filter(Boolean).join('; '),
      });
    }
    
    return joinSpecs;
  }
  
  /**
   * Build column transformation specifications
   */
  private buildTransformations(
    mappings: Mapping[],
    sourceTables: TableDef[],
    targetSchema: SchemaDefinition,
    kg: EnhancedKnowledgeGraph | null,
    targetTableDef?: TableDef
  ): ColumnTransform[] {
    const transforms: ColumnTransform[] = [];
    
    // Build lookup maps
    const sourceColMap = new Map<string, { table: TableDef; col: ColumnDef }>();
    for (const table of sourceTables) {
      for (const col of table.columns) {
        // Map by ID
        sourceColMap.set(col.id, { table, col });
        // Also map by name for flexible lookup
        sourceColMap.set(col.name, { table, col });
        // And by table_column pattern
        sourceColMap.set(`${table.name}_${col.name}`, { table, col });
      }
    }
    
    // Convert SchemaDefinition columns to lookup map
    const targetColMap = new Map<string, { name: string; type: DataType; metadata: ColumnMetadata }>();
    
    // First, add from targetTableDef if available (this has the actual column IDs used in mappings)
    if (targetTableDef) {
      console.log('[DeclarativePipeline] Using targetTableDef with', targetTableDef.columns.length, 'columns');
      for (const col of targetTableDef.columns) {
        const colData = { 
          name: col.name, 
          type: col.type, 
          metadata: { type: col.type.toString(), description: '' } as ColumnMetadata
        };
        // Map by actual column ID (this is what mappings use!)
        targetColMap.set(col.id, colData);
        // Also by name
        targetColMap.set(col.name, colData);
        console.log(`[DeclarativePipeline] Target col: id="${col.id}", name="${col.name}"`);
      }
    } else {
      console.log('[DeclarativePipeline] No targetTableDef provided, using SchemaDefinition only');
    }
    
    // Also add from SchemaDefinition for schema-based lookups
    for (const [colName, colMeta] of Object.entries(targetSchema.columns)) {
      // Create a pseudo-id for target columns
      const colId = `${targetSchema.name}_${colName}`;
      const colData = { 
        name: colName, 
        type: this.mapSchemaTypeToDataType(colMeta.type), 
        metadata: colMeta 
      };
      // Only add if not already present (prefer targetTableDef)
      if (!targetColMap.has(colId)) {
        targetColMap.set(colId, colData);
      }
      if (!targetColMap.has(colName)) {
        targetColMap.set(colName, colData);
      }
      // Map by various ID patterns
      targetColMap.set(`col-${targetSchema.name}-${colName}`, colData);
      targetColMap.set(`target_${colName}`, colData);
    }
    
    console.log('[DeclarativePipeline] Building transformations from', mappings.length, 'mappings');
    console.log('[DeclarativePipeline] Source columns:', Array.from(sourceColMap.keys()).slice(0, 10));
    console.log('[DeclarativePipeline] Target columns:', Array.from(targetColMap.keys()).slice(0, 10));
    
    // Log first few mappings for debugging
    if (mappings.length > 0) {
      console.log('[DeclarativePipeline] First mappings:', mappings.slice(0, 3).map(m => ({
        src: m.sourceColumnId,
        tgt: m.targetColumnId,
        conf: m.confidence
      })));
    }
    
    for (const mapping of mappings) {
      let source = sourceColMap.get(mapping.sourceColumnId);
      let target = targetColMap.get(mapping.targetColumnId);
      
      // Try alternative lookups if not found
      if (!source) {
        // Try extracting column name from ID patterns like "src_tablename_0"
        const parts = mapping.sourceColumnId.split('_');
        if (parts.length >= 2) {
          const possibleName = parts[parts.length - 1];
          source = sourceColMap.get(possibleName);
        }
      }
      
      if (!target) {
        // Try extracting column name from ID patterns like "col-tablename-colname"
        const parts = mapping.targetColumnId.split('-');
        if (parts.length >= 3) {
          const possibleName = parts.slice(2).join('-');
          target = targetColMap.get(possibleName);
        }
        // Also try the last part after underscore
        const underscoreParts = mapping.targetColumnId.split('_');
        if (!target && underscoreParts.length >= 2) {
          const possibleName = underscoreParts[underscoreParts.length - 1];
          target = targetColMap.get(possibleName);
        }
      }
      
      if (!source || !target) {
        console.warn('[DeclarativePipeline] Skipping mapping - source or target not found:', {
          sourceColumnId: mapping.sourceColumnId,
          targetColumnId: mapping.targetColumnId,
          sourceFound: !!source,
          targetFound: !!target
        });
        continue;
      }
      
      // Get concept info from KG
      let conceptId: string | undefined;
      let conceptName: string | undefined;
      let conceptFamily: string | undefined;
      
      if (kg) {
        const sourceColNode = kg.nodes.find(
          n => n.type === 'column' && 
               (n.id.includes(mapping.sourceColumnId) || n.name === source.col.name)
        );
        if (sourceColNode) {
          conceptId = sourceColNode.conceptId;
          conceptName = sourceColNode.conceptName;
          
          const concept = CORE_CONCEPTS.find(c => c.id === conceptId);
          conceptFamily = concept?.family;
        }
      }
      
      // Detect unit conversion
      const unitConversion = detectUnitConversion(
        source.col.name,
        target.name
      );
      
      // Determine transformation logic
      let logic: TransformLogic = 'direct';
      let expression: string | undefined;
      
      if (unitConversion) {
        logic = 'unit_convert';
      } else if (source.col.type !== target.type) {
        logic = 'cast';
      } else if (target.type === DataType.STRING && conceptFamily === 'identifier') {
        logic = 'normalize_string';
      } else if (target.type === DataType.DATE) {
        logic = 'parse_date';
      }
      
      // Use mapping transformation if provided
      if (mapping.transformation?.expression) {
        logic = 'custom_expression';
        expression = mapping.transformation.expression;
      }
      
      transforms.push({
        targetColumn: target.name,
        targetType: target.type,
        sourceTable: source.table.name,
        sourceColumn: source.col.name,
        conceptId,
        conceptName,
        conceptFamily,
        logic,
        unitConversion: unitConversion || undefined,
        expression,
        confidence: mapping.confidence,
        derivedFrom: mapping.isConfirmed ? 'user_confirmed' : 'mapping_engine',
        reasoning: mapping.reasons?.join('; '),
      });
    }
    
    return transforms;
  }
  
  /**
   * Build validation specifications
   */
  private buildValidations(
    transformations: ColumnTransform[],
    targetSchema: SchemaDefinition
  ): ValidationSpec[] {
    const validations: ValidationSpec[] = [];
    
    for (const transform of transformations) {
      // Get concept-derived validations
      if (transform.conceptId) {
        const conceptValidations = getConceptValidations(transform.conceptId);
        for (const v of conceptValidations) {
          validations.push({
            ...v,
            column: transform.targetColumn,
          });
        }
      }
      
      // Add type-based validations based on concept
      // Note: Schema-defined required fields can be added when schema supports 'required' property
    }
    
    
    // Deduplicate validations
    const seen = new Set<string>();
    return validations.filter(v => {
      const key = `${v.column}|${v.rule}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  
  /**
   * Build aggregation specification if grain transformation needed
   */
  private buildAggregationSpec(
    sourceTables: DeclarativePipelineSpec['sourceTables'],
    targetGrain: TableGrain,
    transformations: ColumnTransform[],
    targetSchema: SchemaDefinition
  ): AggregationSpec | undefined {
    // Find source grains
    const sourceGrains = sourceTables
      .map(t => t.grain)
      .filter((g): g is TableGrain => g !== undefined && g !== 'Unknown');
    
    if (sourceGrains.length === 0) return undefined;
    
    // Check if grain transformation needed (e.g., Daily → Monthly)
    const needsAggregation = sourceGrains.some(sg => {
      if (sg === 'Daily' && targetGrain === 'Monthly') return true;
      if (sg === 'Test' && targetGrain === 'Monthly') return true;
      if (sg === 'Event' && targetGrain === 'Monthly') return true;
      return false;
    });
    
    if (!needsAggregation) return undefined;
    
    // Determine group by columns
    const groupBy: string[] = [];
    const dimensionConcepts = ['entity_identifier', 'location_name', 'category'];
    
    for (const transform of transformations) {
      if (transform.conceptFamily === 'identifier' || 
          dimensionConcepts.includes(transform.conceptId || '')) {
        groupBy.push(transform.targetColumn);
      }
    }
    
    // Add time grouping based on target grain
    const timeColumns = Object.entries(targetSchema.columns).filter(([name, meta]) => 
      name.toLowerCase().includes('date') || 
      name.toLowerCase().includes('month') ||
      name.toLowerCase().includes('year')
    );
    
    for (const [colName] of timeColumns) {
      if (!groupBy.includes(colName)) {
        groupBy.push(colName);
      }
    }
    
    // Determine aggregation rules per column
    const columnRules: Record<string, AggregationRule> = {};
    
    for (const transform of transformations) {
      if (groupBy.includes(transform.targetColumn)) continue;
      
      // Concept-based aggregation rules
      const family = transform.conceptFamily;
      
      if (family === 'volume' || family === 'production_rate') {
        columnRules[transform.targetColumn] = 'SUM';
      } else if (family === 'pressure' || family === 'temperature') {
        columnRules[transform.targetColumn] = 'AVG';
      } else if (family === 'ratio' || family === 'allocation_factor' || family === 'watercut') {
        columnRules[transform.targetColumn] = 'AVG';
      } else if (family === 'uptime') {
        columnRules[transform.targetColumn] = 'SUM';
      } else if (family === 'permeability' || family === 'skin') {
        columnRules[transform.targetColumn] = 'LAST';  // Usually single test value
      } else {
        // Default to LAST for unknown
        columnRules[transform.targetColumn] = 'LAST';
      }
    }
    
    return {
      groupBy,
      columnRules,
      sourceGrain: sourceGrains[0],
      targetGrain,
    };
  }
  
  /**
   * Build quality rules
   */
  private buildQualityRules(
    options: GeneratePipelineOptions,
    targetSchema: SchemaDefinition
  ): DeclarativePipelineSpec['qualityRules'] {
    const rules: DeclarativePipelineSpec['qualityRules'] = {};
    
    if (options.deduplicateBy && options.deduplicateBy.length > 0) {
      rules.deduplicateBy = options.deduplicateBy;
    }
    
    if (options.filterCondition) {
      rules.filterCondition = options.filterCondition;
    }
    
    return Object.keys(rules).length > 0 ? rules : undefined;
  }
  
  /**
   * Build lineage metadata
   */
  private buildLineage(
    sourceTables: TableDef[],
    mappings: Mapping[]
  ): LineageMetadata {
    return {
      sourceFiles: sourceTables.map(t => t.file?.name || t.name).filter(Boolean),
      sourceTables: sourceTables.map(t => t.name),
      mappingEngineVersion: '2.0.0',
      kgVersion: '3.0.0',
      generatedAt: new Date().toISOString(),
      generatedBy: 'DeclarativePipelineGenerator',
    };
  }
  
  /**
   * Export spec to JSON string
   */
  exportToJson(spec: DeclarativePipelineSpec, pretty: boolean = true): string {
    return JSON.stringify(spec, null, pretty ? 2 : 0);
  }
  
  /**
   * Parse spec from JSON string
   */
  parseFromJson(json: string): DeclarativePipelineSpec {
    return JSON.parse(json) as DeclarativePipelineSpec;
  }
  
  /**
   * Validate a pipeline spec
   */
  validateSpec(spec: DeclarativePipelineSpec): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    
    // Required fields
    if (!spec.id) errors.push('Missing spec id');
    if (!spec.targetTable) errors.push('Missing target table');
    if (!spec.targetSchema) errors.push('Missing target schema');
    if (!spec.sourceTables || spec.sourceTables.length === 0) {
      errors.push('No source tables defined');
    }
    if (!spec.transformations || spec.transformations.length === 0) {
      errors.push('No transformations defined');
    }
    
    // Validate joins reference existing tables
    const tableNames = new Set(spec.sourceTables.map(t => t.name));
    for (const join of spec.joins) {
      if (!tableNames.has(join.leftTable)) {
        errors.push(`Join references unknown left table: ${join.leftTable}`);
      }
      if (!tableNames.has(join.rightTable)) {
        errors.push(`Join references unknown right table: ${join.rightTable}`);
      }
    }
    
    // Validate transformations reference source tables
    for (const transform of spec.transformations) {
      if (!tableNames.has(transform.sourceTable)) {
        errors.push(`Transform references unknown source table: ${transform.sourceTable}`);
      }
    }
    
    return {
      valid: errors.length === 0,
      errors,
    };
  }
  
  /**
   * Map schema type string to DataType enum
   */
  private mapSchemaTypeToDataType(schemaType: string): DataType {
    const normalized = schemaType.toLowerCase();
    if (normalized.includes('int') || normalized.includes('float') || 
        normalized.includes('double') || normalized.includes('decimal') ||
        normalized.includes('numeric') || normalized.includes('number')) {
      return DataType.NUMBER;
    }
    if (normalized.includes('date')) {
      return DataType.DATE;
    }
    if (normalized.includes('timestamp') || normalized.includes('datetime')) {
      return DataType.TIMESTAMP;
    }
    if (normalized.includes('bool')) {
      return DataType.BOOLEAN;
    }
    return DataType.STRING;
  }
}

// Export singleton
export const declarativePipelineGenerator = new DeclarativePipelineGenerator();

// Convenience function
export const generateDeclarativePipeline = (
  sourceTables: TableDef[],
  mappings: Mapping[],
  joinPlans: { leftTable: string; rightTable: string; leftKey: string; rightKey: string; confidence: number; reasoning?: string }[],
  knowledgeGraph: EnhancedKnowledgeGraph | null,
  options: GeneratePipelineOptions
): DeclarativePipelineSpec => {
  return declarativePipelineGenerator.generateSpec(
    sourceTables,
    mappings,
    joinPlans,
    knowledgeGraph,
    options
  );
};
