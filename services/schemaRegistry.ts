/**
 * Schema Registry Service
 * 
 * Manages canonical schema definitions loaded from JSON metadata.
 * Provides optimized lookups for auto-mapping.
 */

import { ColumnDef, DataType, TableDef } from '../types';
import canonicalSchemasData from '../schemas/canonicalSchemas.json';
import worldDataSchemasData from '../schemas/worldDataSchemas.json';

// --- Types for Schema Metadata ---

export interface UnitConversion {
  factor?: number;
  formula: string;
}

export interface ColumnMetadata {
  type: string;
  description?: string;
  required?: boolean;
  isPrimaryKey?: boolean;
  unit?: string;
  aliases?: string[];
  keywords?: string[];
  patterns?: string[];
  examples?: string[];
  allowedValues?: string[];
  range?: { min: number; max: number };
  unitConversions?: Record<string, UnitConversion>;
}

export interface ForeignKeyDefinition {
  columns: string[];
  refTable: string;
  refColumns: string[];
  description?: string;
}

export interface SchemaDefinition {
  name: string;
  description: string;
  domain: string;
  /** Optional role, e.g. fact_production, dimension, fact_pta */
  tableRole?: string;
  /** Table grain description from canonicalSchemas.json */
  grain?: string;
  /** Explicit primary key columns if defined at table level */
  primaryKeys?: string[];
  /** Foreign key relationships defined at table level */
  foreignKeys?: ForeignKeyDefinition[];
  /** Optional ontologies / engineering logic blocks, passed through as-is */
  eventTypeOntology?: unknown;
  testTypeOntology?: unknown;
  engineeringLogic?: unknown;
  linksToOtherTables?: string[];
  columns: Record<string, ColumnMetadata>;
}

export interface TableRelationship {
  leftTable: string;
  rightTable: string;
  joinKeys: string[];
  joinType: string;
  description: string;
}

export interface CanonicalSchemas {
  version: string;
  description: string;
  tableRelationships?: TableRelationship[];
  schemas: Record<string, SchemaDefinition>;
}

// --- Precomputed Lookup Tables for Fast Matching ---

interface AliasLookup {
  schemaId: string;
  columnName: string;
  metadata: ColumnMetadata;
}

class SchemaRegistry {
  private schemas: CanonicalSchemas;
  private aliasIndex: Map<string, AliasLookup[]> = new Map();
  private patternIndex: Array<{ pattern: RegExp; schemaId: string; columnName: string }> = [];

  constructor() {
    // Merge both oil & gas and world data schemas
    const oilGasSchemas = canonicalSchemasData as CanonicalSchemas;
    const worldSchemas = worldDataSchemasData as CanonicalSchemas;
    
    this.schemas = {
      version: oilGasSchemas.version,
      description: 'Combined Oil & Gas and World Data Schemas',
      tableRelationships: [
        ...(oilGasSchemas.tableRelationships || []),
        ...(worldSchemas.tableRelationships || [])
      ],
      schemas: {
        ...oilGasSchemas.schemas,
        ...worldSchemas.schemas
      }
    };
    
    this.buildIndexes();
  }

  /**
   * Build optimized indexes for O(1) alias lookup
   */
  private buildIndexes(): void {
    for (const [schemaId, schema] of Object.entries(this.schemas.schemas)) {
      for (const [columnName, metadata] of Object.entries(schema.columns)) {
        // Index the column name itself
        this.addToAliasIndex(columnName.toLowerCase(), schemaId, columnName, metadata);
        
        // Index all aliases
        if (metadata.aliases) {
          for (const alias of metadata.aliases) {
            this.addToAliasIndex(alias.toLowerCase(), schemaId, columnName, metadata);
          }
        }

        // Build pattern index
        if (metadata.patterns) {
          for (const pattern of metadata.patterns) {
            try {
              this.patternIndex.push({
                pattern: new RegExp(pattern, 'i'),
                schemaId,
                columnName
              });
            } catch (e) {
              console.warn(`Invalid regex pattern: ${pattern}`);
            }
          }
        }
      }
    }
  }

  private addToAliasIndex(alias: string, schemaId: string, columnName: string, metadata: ColumnMetadata): void {
    const normalized = this.normalizeForLookup(alias);
    if (!this.aliasIndex.has(normalized)) {
      this.aliasIndex.set(normalized, []);
    }
    this.aliasIndex.get(normalized)!.push({ schemaId, columnName, metadata });
  }

  private normalizeForLookup(str: string): string {
    return str
      .toLowerCase()
      .replace(/[_\-\s\.]/g, '')  // Remove separators
      .replace(/([a-z])([A-Z])/g, '$1$2'.toLowerCase()); // Flatten camelCase
  }

  /**
   * Get all available schema definitions
   */
  getSchemas(): Record<string, SchemaDefinition> {
    return this.schemas.schemas;
  }

  /**
   * Get a specific schema by ID
   */
  getSchema(schemaId: string): SchemaDefinition | undefined {
    return this.schemas.schemas[schemaId];
  }

  /**
   * Get high-level table metadata (grain, keys, FKs, ontologies)
   */
  getTableMetadata(schemaId: string): SchemaDefinition | undefined {
    return this.schemas.schemas[schemaId];
  }

  /**
   * Get list of schema IDs
   */
  getSchemaIds(): string[] {
    return Object.keys(this.schemas.schemas);
  }

  /**
   * Get declared table-level relationships between canonical tables
   */
  getTableRelationships(): TableRelationship[] {
    return this.schemas.tableRelationships || [];
  }

  /**
   * Convert a schema definition to TableDef for the UI
   */
  schemaToTableDef(schemaId: string): TableDef | null {
    const schema = this.getSchema(schemaId);
    if (!schema) return null;

    const columns: ColumnDef[] = Object.entries(schema.columns).map(([name, meta]) => ({
      id: `${schemaId}_${name}`,
      name,
      type: this.mapType(meta.type),
      tableName: schema.name,
      sampleValues: meta.examples || [],
      stats: undefined
    }));

    const primaryKeys = Object.entries(schema.columns)
      .filter(([_, meta]) => meta.isPrimaryKey)
      .map(([name]) => name);

    return {
      id: schemaId,
      name: schema.name,
      columns,
      type: 'TARGET',
      primaryKey: primaryKeys,
      rowCount: 0
    };
  }

  private mapType(typeStr: string): DataType {
    const map: Record<string, DataType> = {
      'STRING': DataType.STRING,
      'NUMBER': DataType.NUMBER,
      'DATE': DataType.DATE,
      'BOOLEAN': DataType.BOOLEAN
    };
    return map[typeStr.toUpperCase()] || DataType.UNKNOWN;
  }

  /**
   * Fast O(1) alias lookup
   * Returns all matching columns across all schemas
   */
  lookupByAlias(sourceColumnName: string): AliasLookup[] {
    const normalized = this.normalizeForLookup(sourceColumnName);
    return this.aliasIndex.get(normalized) || [];
  }

  /**
   * Pattern-based lookup for columns with specific naming patterns
   */
  lookupByPattern(sampleValue: string): Array<{ schemaId: string; columnName: string }> {
    const matches: Array<{ schemaId: string; columnName: string }> = [];
    for (const { pattern, schemaId, columnName } of this.patternIndex) {
      if (pattern.test(sampleValue)) {
        matches.push({ schemaId, columnName });
      }
    }
    return matches;
  }

  /**
   * Get column metadata for a specific schema and column
   */
  getColumnMetadata(schemaId: string, columnName: string): ColumnMetadata | undefined {
    return this.schemas.schemas[schemaId]?.columns[columnName];
  }

  /**
   * Get unit conversion formula if needed
   */
  getUnitConversion(schemaId: string, columnName: string, sourceUnit: string): UnitConversion | undefined {
    const meta = this.getColumnMetadata(schemaId, columnName);
    if (!meta?.unitConversions) return undefined;
    
    const normalizedUnit = sourceUnit.toLowerCase().replace(/[\/\s]/g, '');
    
    for (const [unit, conversion] of Object.entries(meta.unitConversions)) {
      if (unit.toLowerCase().replace(/[\/\s]/g, '') === normalizedUnit) {
        return conversion;
      }
    }
    return undefined;
  }

  /**
   * Validate a value against column constraints
   */
  validateValue(schemaId: string, columnName: string, value: any): { valid: boolean; reason?: string } {
    const meta = this.getColumnMetadata(schemaId, columnName);
    if (!meta) return { valid: true };

    // Range check for numbers
    if (meta.range && typeof value === 'number') {
      if (value < meta.range.min || value > meta.range.max) {
        return { valid: false, reason: `Value ${value} outside range [${meta.range.min}, ${meta.range.max}]` };
      }
    }

    // Allowed values check
    if (meta.allowedValues && !meta.allowedValues.includes(String(value).toUpperCase())) {
      return { valid: false, reason: `Value '${value}' not in allowed values: ${meta.allowedValues.join(', ')}` };
    }

    return { valid: true };
  }
}

// Singleton instance
export const schemaRegistry = new SchemaRegistry();
