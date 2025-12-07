/**
 * Smart Schema Matcher Service
 * 
 * Analyzes input tables and recommends the best matching target schema
 * from the Knowledge Map based on:
 * 1. Column coverage
 * 2. Primary Key detection
 * 3. Required column presence
 * 4. Data type compatibility
 */

import { TableDef, ColumnDef } from '../types';
import { schemaRegistry, SchemaDefinition } from './schemaRegistry';
import { autoMapper } from './autoMapper';

export interface SchemaMatchResult {
  schemaId: string;
  schemaName: string;
  confidence: number; // 0-1
  matchCount: number;
  totalColumns: number;
  coverage: number; // matchCount / totalColumns
  strongMatches: string[]; // Primary keys or required columns found
  reasoning: string[];
}

export class SmartMatcher {
  
  /**
   * Analyze input tables and return ranked schema recommendations
   */
  match(sourceTables: TableDef[]): SchemaMatchResult[] {
    const allSourceColumns = sourceTables.flatMap(t => t.columns);
    const schemas = schemaRegistry.getSchemas();
    const results: SchemaMatchResult[] = [];

    for (const [schemaId, schema] of Object.entries(schemas)) {
      const result = this.evaluateSchema(schemaId, schema, allSourceColumns);
      results.push(result);
    }

    // Sort by confidence descending
    return results.sort((a, b) => b.confidence - a.confidence);
  }

  private evaluateSchema(schemaId: string, schema: SchemaDefinition, sourceColumns: ColumnDef[]): SchemaMatchResult {
    // 1. Run AutoMapper to get raw column matches
    // We use a lower threshold here to catch potential matches, then filter
    const mappings = autoMapper.mapAllColumns(sourceColumns, schemaId);
    
    const matchCount = mappings.length;
    const totalColumns = Object.keys(schema.columns).length;
    const coverage = totalColumns > 0 ? matchCount / totalColumns : 0;

    // 2. Analyze "Strong Signals" (Primary Keys & Required Columns)
    const strongMatches: string[] = [];
    let requiredFound = 0;
    let requiredTotal = 0;
    let pkFound = 0;
    let pkTotal = 0;

    for (const [colName, meta] of Object.entries(schema.columns)) {
      const isMapped = mappings.some(m => m.targetColumnId === `${schemaId}_${colName}`);
      
      if (meta.isPrimaryKey) {
        pkTotal++;
        if (isMapped) {
          pkFound++;
          strongMatches.push(colName);
        }
      }

      if (meta.required) {
        requiredTotal++;
        if (isMapped) requiredFound++;
      }
    }

    // 3. Calculate Confidence Score
    // Base score is coverage (40% weight)
    let confidence = coverage * 0.4;

    // Boost for average mapping confidence (30% weight)
    const avgMapConfidence = mappings.length > 0 
      ? mappings.reduce((sum, m) => sum + m.confidence, 0) / mappings.length 
      : 0;
    confidence += avgMapConfidence * 0.3;

    // Boost for Primary Keys (Critical for identity) (20% weight)
    if (pkTotal > 0) {
      confidence += (pkFound / pkTotal) * 0.2;
    } else {
      // If no PK defined, distribute weight to coverage
      confidence += coverage * 0.1;
    }

    // Boost for Required Columns (10% weight)
    if (requiredTotal > 0) {
      confidence += (requiredFound / requiredTotal) * 0.1;
    }

    // Penalties
    // If we matched very few columns but they were high confidence, 
    // it might be a false positive (e.g. just "ID" matched).
    if (matchCount < 2 && totalColumns > 5) {
      confidence *= 0.5;
    }

    const reasoning: string[] = [];
    if (pkFound === pkTotal && pkTotal > 0) reasoning.push('All Primary Keys matched');
    else if (pkFound > 0) reasoning.push(`Matched ${pkFound}/${pkTotal} Primary Keys`);
    
    if (coverage > 0.8) reasoning.push('High column coverage (>80%)');
    else if (coverage > 0.5) reasoning.push('Good column coverage (>50%)');
    
    if (matchCount > 0) reasoning.push(`Mapped ${matchCount} columns`);

    return {
      schemaId,
      schemaName: schema.name,
      confidence: Math.min(confidence, 1.0),
      matchCount,
      totalColumns,
      coverage,
      strongMatches,
      reasoning
    };
  }
}

export const smartMatcher = new SmartMatcher();
