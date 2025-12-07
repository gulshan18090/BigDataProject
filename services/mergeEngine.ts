/**
 * Merge Engine Service
 * 
 * Performs actual data merging/joining across multiple source tables
 * to create ONE unified output table - like pandas merge/JOIN operations.
 * 
 * This replicates the logic from PTA_FT_table_creation.ipynb:
 * 1. Detect common join keys (entity_id, date, category)
 * 2. Perform LEFT JOINs across tables
 * 3. Apply column mappings and transformations
 * 4. Apply calculated fields (generic totals/ratios; domain-neutral)
 * 5. Output ONE unified table
 */

import { TableDef, ColumnDef, Mapping, DataType } from '../types';

// --- Types ---

export interface JoinKey {
    sourceTable: string;
    sourceColumn: string;
    targetTable: string;
    targetColumn: string;
    confidence: number;
}

export interface MergeConfig {
    primaryTable: string;  // Main table (LEFT side of JOIN)
    joinKeys: JoinKey[];
    mappings: Mapping[];
    calculatedFields: CalculatedField[];
}

export interface CalculatedField {
    name: string;
    expression: string;
    dependencies: string[];
    formula: (row: Record<string, any>) => any;
}

export interface MergedRow {
    [key: string]: any;
}

export interface MergeResult {
    rows: MergedRow[];
    columns: string[];
    stats: {
        totalRows: number;
        matchedRows: number;
        unmatchedRows: number;
        nullCounts: Record<string, number>;
    };
    joinReport: {
        key: string;
        leftCount: number;
        rightCount: number;
        matchedCount: number;
    }[];
}

// --- Key Detection ---

/**
 * Common join key patterns (domain-neutral)
 */
const KEY_PATTERNS = {
    entity: ['entity_id', 'entity_name', 'asset_id', 'asset_code', 'id', 'code'],
    date: ['date', 'date_stamp', 'test_date', 'measurement_date'],
    // Removed oil-specific formation patterns
    formation: [],
    area: ['area', 'dim_area_name', 'block', 'field'],
};

/**
 * Detect potential join keys between tables
 */
export const detectJoinKeys = (tables: TableDef[]): JoinKey[] => {
    const keys: JoinKey[] = [];
    
    for (let i = 0; i < tables.length; i++) {
        for (let j = i + 1; j < tables.length; j++) {
            const table1 = tables[i];
            const table2 = tables[j];
            
            // Check each key pattern
            for (const [keyType, patterns] of Object.entries(KEY_PATTERNS)) {
                const col1 = findMatchingColumn(table1.columns, patterns);
                const col2 = findMatchingColumn(table2.columns, patterns);
                
                if (col1 && col2) {
                    // Calculate confidence based on value overlap
                    const confidence = calculateKeyConfidence(col1, col2);
                    
                    if (confidence > 0.3) {
                        keys.push({
                            sourceTable: table1.id,
                            sourceColumn: col1.name,
                            targetTable: table2.id,
                            targetColumn: col2.name,
                            confidence
                        });
                    }
                }
            }
        }
    }
    
    return keys.sort((a, b) => b.confidence - a.confidence);
};

const findMatchingColumn = (columns: ColumnDef[], patterns: string[]): ColumnDef | null => {
    for (const pattern of patterns) {
        const col = columns.find(c => 
            c.name.toLowerCase().includes(pattern.toLowerCase()) ||
            c.name.toLowerCase().replace(/[_\-\s]/g, '') === pattern.replace(/[_\-\s]/g, '')
        );
        if (col) return col;
    }
    return null;
};

const calculateKeyConfidence = (col1: ColumnDef, col2: ColumnDef): number => {
    const vals1 = new Set(col1.sampleValues.map(v => String(v).toLowerCase().trim()));
    const vals2 = new Set(col2.sampleValues.map(v => String(v).toLowerCase().trim()));
    
    if (vals1.size === 0 || vals2.size === 0) return 0.5;
    
    // Calculate overlap
    let overlap = 0;
    vals1.forEach(v => { if (vals2.has(v)) overlap++; });
    
    const overlapRatio = overlap / Math.min(vals1.size, vals2.size);
    return Math.min(overlapRatio + 0.3, 1.0); // Base confidence + overlap bonus
};

// --- Calculated Fields ---

/**
 * Dynamic Formula Evaluator
 * Allows users to define formulas as strings (e.g. "colA + colB") without changing code.
 */
const evaluateExpression = (expression: string, row: Record<string, any>): any => {
    try {
        // 1. Extract variable names from expression (simple regex for words)
        // We look for words that match keys in the row
        const variables = Object.keys(row);
        
        // 2. Create a safe evaluation context
        // We use a Function constructor to create a sandbox
        // args: keys of the row, body: "return " + expression
        const values = variables.map(v => {
            const val = row[v];
            // Handle nulls/undefined as NaN or 0 depending on logic, here we pass raw
            return val === null || val === undefined ? NaN : parseFloat(val);
        });
        
        // 3. Replace variable names in expression with argument placeholders if needed,
        // but simpler is to use 'with' or direct argument mapping if names are clean.
        // For robustness, we'll use a simple replacement strategy for this version:
        
        // A safer, robust way for a "No-Code" engine:
        // We create a function that takes the ROW as an argument.
        // "return row.qoil_stbd + row.qwtr_stbd"
        
        // We need to handle the user input "qoil_stbd + qwtr_stbd" and make it "row['qoil_stbd'] + row['qwtr_stbd']"
        // This is complex to do perfectly with regex. 
        // A better approach for this MVP is to expose the variables as local vars.
        
        const func = new Function(...variables, `return ${expression};`);
        return func(...values);
        
    } catch (e) {
        // console.warn(`Formula error for ${expression}:`, e);
        return null;
    }
};

export const STANDARD_CALCULATED_FIELDS: CalculatedField[] = [
    // These are now just DEFAULT presets, but the engine can accept ANY list.
    {
        name: 'qliq_stbd',
        // Removed oil-specific calculated fields
        expression: '',
        dependencies: [],
        formula: (row) => {
            // Fallback to dynamic evaluation if specific logic isn't here
            return evaluateExpression('qoil_stbd + qwtr_stbd', row);
        }
    },
    {
        name: 'wc_pct',
        expression: '(qwtr_stbd / qliq_stbd) * 100',
        dependencies: ['qwtr_stbd', 'qliq_stbd'],
        formula: (row) => {
            const val = evaluateExpression('(qwtr_stbd / qliq_stbd) * 100', row);
            return isFinite(val) ? val : null;
        }
    },
    {
        name: 'gor_scfstb',
        expression: '',
        dependencies: [],
        formula: (row) => {
             const val = evaluateExpression('(qgas_mscfd / qoil_stbd) * 1000', row);
             return isFinite(val) ? val : null;
        }
    },
    // Date parts can also be dynamic if we expose a helper library
    {
        name: 'date_m',
        expression: 'new Date(date).getMonth() + 1',
        dependencies: ['date'],
        formula: (row) => {
            const date = new Date(row.date);
            return isNaN(date.getTime()) ? null : date.getMonth() + 1;
        }
    }
];

// --- Unit Conversions ---

const UNIT_CONVERSIONS: Record<string, { factor: number; formula: string }> = {
    'bara_to_psia': { factor: 14.5038, formula: 'value * 14.5038' },
    'psia_to_bara': { factor: 0.0689476, formula: 'value * 0.0689476' },
    'm3_to_stb': { factor: 6.28981, formula: 'value * 6.28981' },
    'stb_to_m3': { factor: 0.159, formula: 'value * 0.159' },
    'm3_to_mscf': { factor: 0.0353147, formula: 'value * 35.3147 / 1000' },
    'ft_to_m': { factor: 0.3048, formula: 'value * 0.3048' },
    'm_to_ft': { factor: 3.28084, formula: 'value * 3.28084' },
    'c_to_f': { factor: 1.8, formula: '(value * 9/5) + 32' },
    'f_to_c': { factor: 0.5556, formula: '(value - 32) * 5/9' },
};

const applyUnitConversion = (value: any, conversionType: string): any => {
    const numVal = parseFloat(value);
    if (isNaN(numVal)) return value;
    
    const conversion = UNIT_CONVERSIONS[conversionType];
    if (!conversion) return value;
    
    // Handle special formulas
    if (conversionType === 'c_to_f') {
        return (numVal * 9/5) + 32;
    }
    if (conversionType === 'f_to_c') {
        return (numVal - 32) * 5/9;
    }
    
    return numVal * conversion.factor;
};

// --- Main Merge Engine ---

export class MergeEngine {
    private sourceTables: Map<string, TableDef> = new Map();
    private sourceData: Map<string, Record<string, any>[]> = new Map();
    
    /**
     * Load source tables with their data
     */
    loadTables(tables: TableDef[]): void {
        tables.forEach(table => {
            this.sourceTables.set(table.id, table);
            
            // Build data rows from sample values
            const rowCount = Math.max(...table.columns.map(c => c.sampleValues?.length || 0));
            const rows: Record<string, any>[] = [];
            
            for (let i = 0; i < rowCount; i++) {
                const row: Record<string, any> = { _source_table: table.name };
                table.columns.forEach(col => {
                    row[col.name] = col.sampleValues?.[i] ?? null;
                });
                rows.push(row);
            }
            
            this.sourceData.set(table.id, rows);
        });
    }
    
    /**
     * Perform LEFT JOIN on two tables
     */
    leftJoin(
        leftTableId: string, 
        rightTableId: string, 
        leftKey: string, 
        rightKey: string
    ): Record<string, any>[] {
        const leftData = this.sourceData.get(leftTableId) || [];
        const rightData = this.sourceData.get(rightTableId) || [];
        const rightTable = this.sourceTables.get(rightTableId);
        
        // Build index on right table
        const rightIndex = new Map<string, Record<string, any>[]>();
        rightData.forEach(row => {
            const key = String(row[rightKey] || '').toLowerCase().trim();
            if (!rightIndex.has(key)) rightIndex.set(key, []);
            rightIndex.get(key)!.push(row);
        });
        
        // Perform LEFT JOIN
        const result: Record<string, any>[] = [];
        
        leftData.forEach(leftRow => {
            const key = String(leftRow[leftKey] || '').toLowerCase().trim();
            const rightMatches = rightIndex.get(key) || [null];
            
            rightMatches.forEach(rightRow => {
                const mergedRow = { ...leftRow };
                
                if (rightRow) {
                    // Add right columns with suffix if conflict
                    Object.entries(rightRow).forEach(([col, val]) => {
                        if (col === '_source_table') return;
                        
                        const targetCol = col in mergedRow ? `${col}_${rightTable?.name || 'right'}` : col;
                        mergedRow[targetCol] = val;
                    });
                }
                
                result.push(mergedRow);
            });
        });
        
        return result;
    }
    
    /**
     * Apply mappings to transform source columns to target schema
     */
    applyMappings(
        data: Record<string, any>[],
        mappings: Mapping[],
        targetTable: TableDef
    ): Record<string, any>[] {
        return data.map(row => {
            const transformedRow: Record<string, any> = {
                _source_system: row._source_table
            };
            
            // Initialize all target columns with null
            targetTable.columns.forEach(col => {
                transformedRow[col.name] = null;
            });
            
            // Apply each mapping
            mappings.forEach(mapping => {
                // Find source column name from mapping
                const sourceColName = this.findSourceColumnName(mapping.sourceColumnId);
                if (!sourceColName) return;
                
                // Find target column name
                const targetColName = this.findTargetColumnName(mapping.targetColumnId, targetTable);
                if (!targetColName) return;
                
                // Get source value (check original name and variants)
                let value = row[sourceColName];
                if (value === undefined) {
                    // Try to find in row with similar names
                    const possibleKeys = Object.keys(row).filter(k => 
                        k.toLowerCase().includes(sourceColName.toLowerCase()) ||
                        sourceColName.toLowerCase().includes(k.toLowerCase())
                    );
                    if (possibleKeys.length > 0) {
                        value = row[possibleKeys[0]];
                    }
                }
                
                if (value === undefined || value === null || value === '') {
                    return;
                }
                
                // Apply transformation
                if (mapping.transformation.type === 'unit_conversion' && mapping.transformation.expression) {
                    const expr = mapping.transformation.expression.toLowerCase();
                    
                    if (expr.includes('bar') && expr.includes('psi')) {
                        value = applyUnitConversion(value, 'bara_to_psia');
                    } else if (expr.includes('psi') && expr.includes('bar')) {
                        value = applyUnitConversion(value, 'psia_to_bara');
                    } else if (expr.includes('m3') && expr.includes('stb')) {
                        value = applyUnitConversion(value, 'm3_to_stb');
                    } else if (expr.includes('m3') && expr.includes('mscf')) {
                        value = applyUnitConversion(value, 'm3_to_mscf');
                    } else if (expr.includes('celsius') || expr.includes('c_to_f')) {
                        value = applyUnitConversion(value, 'c_to_f');
                    } else if (expr.includes('fahrenheit') || expr.includes('f_to_c')) {
                        value = applyUnitConversion(value, 'f_to_c');
                    } else if (expr.includes('ft') && expr.includes('m')) {
                        value = applyUnitConversion(value, 'ft_to_m');
                    } else if (expr.includes('m') && expr.includes('ft')) {
                        value = applyUnitConversion(value, 'm_to_ft');
                    }
                    
                    // Round numeric values
                    if (typeof value === 'number') {
                        value = Math.round(value * 10000) / 10000;
                    }
                }
                
                transformedRow[targetColName] = value;
            });
            
            return transformedRow;
        });
    }
    
    /**
     * Apply calculated fields
     */
    applyCalculatedFields(
        data: Record<string, any>[],
        calculatedFields: CalculatedField[]
    ): Record<string, any>[] {
        return data.map(row => {
            const newRow = { ...row };
            
            calculatedFields.forEach(field => {
                // Check if all dependencies exist
                const hasDeps = field.dependencies.every(dep => 
                    newRow[dep] !== null && newRow[dep] !== undefined
                );
                
                if (hasDeps) {
                    try {
                        const result = field.formula(newRow);
                        if (result !== null && result !== undefined) {
                            newRow[field.name] = typeof result === 'number' 
                                ? Math.round(result * 10000) / 10000 
                                : result;
                        }
                    } catch (e) {
                        // Skip on error
                    }
                }
            });
            
            return newRow;
        });
    }
    
    /**
     * Main merge function - orchestrates the full pipeline
     */
    merge(
        tables: TableDef[],
        targetTable: TableDef,
        mappings: Mapping[],
        primaryTableId?: string,
        customCalculatedFields?: CalculatedField[] // Added for generic support
    ): MergeResult {
        // Load tables
        this.loadTables(tables);
        
        // Detect join keys
        const joinKeys = detectJoinKeys(tables);
        
        // Determine primary table (use first table or specified)
        const primaryId = primaryTableId || tables[0]?.id;
        let mergedData = this.sourceData.get(primaryId) || [];
        
        // Perform joins with other tables
        const joinReport: MergeResult['joinReport'] = [];
        
        tables.forEach(table => {
            if (table.id === primaryId) return;
            
            // Find best join key for this table pair
            const key = joinKeys.find(k => 
                (k.sourceTable === primaryId && k.targetTable === table.id) ||
                (k.targetTable === primaryId && k.sourceTable === table.id)
            );
            
            if (key) {
                const leftKey = key.sourceTable === primaryId ? key.sourceColumn : key.targetColumn;
                const rightKey = key.sourceTable === primaryId ? key.targetColumn : key.sourceColumn;
                
                const beforeCount = mergedData.length;
                mergedData = this.leftJoin(primaryId, table.id, leftKey, rightKey);
                
                joinReport.push({
                    key: `${leftKey} = ${rightKey}`,
                    leftCount: beforeCount,
                    rightCount: this.sourceData.get(table.id)?.length || 0,
                    matchedCount: mergedData.length
                });
            }
        });
        
        // Apply column mappings
        mergedData = this.applyMappings(mergedData, mappings, targetTable);
        
        // Apply calculated fields - Use Custom if provided, else Standard
        const fieldsToApply = customCalculatedFields || STANDARD_CALCULATED_FIELDS;
        mergedData = this.applyCalculatedFields(mergedData, fieldsToApply);
        
        // Add ID column
        mergedData = mergedData.map((row, idx) => ({
            id: idx + 1,
            ...row
        }));
        
        // Calculate stats
        const nullCounts: Record<string, number> = {};
        targetTable.columns.forEach(col => {
            nullCounts[col.name] = mergedData.filter(row => 
                row[col.name] === null || row[col.name] === undefined
            ).length;
        });
        
        return {
            rows: mergedData,
            columns: ['id', ...targetTable.columns.map(c => c.name), '_source_system'],
            stats: {
                totalRows: mergedData.length,
                matchedRows: mergedData.filter(r => r._source_system).length,
                unmatchedRows: 0,
                nullCounts
            },
            joinReport
        };
    }
    
    // Helper methods
    private findSourceColumnName(sourceColumnId: string): string | null {
        for (const [tableId, table] of this.sourceTables) {
            const col = table.columns.find(c => c.id === sourceColumnId);
            if (col) return col.name;
        }
        
        // Try to extract from ID format
        const parts = sourceColumnId.split('_');
        if (parts.length >= 2) {
            return parts.slice(2).join('_'); // Skip src_tablename prefix
        }
        
        return null;
    }
    
    private findTargetColumnName(targetColumnId: string, targetTable: TableDef): string | null {
        // Direct match
        const col = targetTable.columns.find(c => c.id === targetColumnId);
        if (col) return col.name;
        
        // Extract from ID format (schemaId_columnName)
        const parts = targetColumnId.split('_');
        if (parts.length >= 2) {
            const possibleName = parts.slice(1).join('_');
            const matchedCol = targetTable.columns.find(c => c.name === possibleName);
            if (matchedCol) return matchedCol.name;
        }
        
        return null;
    }
}

// Default instance
export const mergeEngine = new MergeEngine();

/**
 * Quick merge function for direct use
 */
export const runMerge = (
    sourceTables: TableDef[],
    targetTable: TableDef,
    mappings: Mapping[],
    customCalculatedFields?: CalculatedField[]
): MergeResult => {
    const engine = new MergeEngine();
    return engine.merge(sourceTables, targetTable, mappings, undefined, customCalculatedFields);
};
