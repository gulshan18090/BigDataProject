import { TableDef, Mapping, ColumnDef } from '../types';

export interface UnifiedRow {
    [key: string]: any;
}

export interface UnificationResult {
    sourceTableId: string;
    rows: UnifiedRow[];
    mappedColumns: number;
    totalColumns: number;
    unmappedTargetColumns: string[];
}

/**
 * Find target column by ID with multiple matching strategies
 * Handles both exact ID match and schema_column format
 */
const findTargetColumn = (targetTable: TableDef, targetColumnId: string): ColumnDef | undefined => {
    // Strategy 1: Direct ID match
    let targetCol = targetTable.columns.find(c => c.id === targetColumnId);
    if (targetCol) return targetCol;
    
    // Strategy 2: Match by name (when targetColumnId is like "schemaId_columnName")
    const parts = targetColumnId.split('_');
    if (parts.length >= 2) {
        // Try removing schema prefix and match by column name
        const possibleName = parts.slice(1).join('_');
        targetCol = targetTable.columns.find(c => c.name === possibleName);
        if (targetCol) return targetCol;
        
        // Also try exact last part only
        const lastPart = parts[parts.length - 1];
        targetCol = targetTable.columns.find(c => c.name === lastPart || c.name.endsWith(lastPart));
        if (targetCol) return targetCol;
    }
    
    // Strategy 3: Case-insensitive name match
    const normalizedId = targetColumnId.toLowerCase().replace(/[_\-\s]/g, '');
    targetCol = targetTable.columns.find(c => 
        c.name.toLowerCase().replace(/[_\-\s]/g, '') === normalizedId ||
        c.id.toLowerCase().replace(/[_\-\s]/g, '') === normalizedId
    );
    
    return targetCol;
};

/**
 * Simulates the Spark Transformation Logic in the Browser.
 * Uses the sample values from the columns to generate a preview of the Silver Layer.
 */
export const runUnificationPreview = (
    sourceTables: TableDef[], 
    targetTable: TableDef, 
    mappings: Mapping[]
): UnificationResult[] => {
    const results: UnificationResult[] = [];

    console.log('[Unification] Starting with:', {
        sourceTables: sourceTables.length,
        targetColumns: targetTable.columns.length,
        mappings: mappings.length
    });

    sourceTables.forEach(sourceTable => {
        // 1. Filter mappings relevant to this source table
        const tableMappings = mappings.filter(m => {
            const col = sourceTable.columns.find(c => c.id === m.sourceColumnId);
            return !!col;
        });

        console.log(`[Unification] Table "${sourceTable.name}":`, {
            totalSourceCols: sourceTable.columns.length,
            relevantMappings: tableMappings.length
        });

        if (tableMappings.length === 0) {
            // Still include the table but with no mappings
            results.push({
                sourceTableId: sourceTable.id,
                rows: [],
                mappedColumns: 0,
                totalColumns: targetTable.columns.length,
                unmappedTargetColumns: targetTable.columns.map(c => c.name)
            });
            return;
        }

        // 2. Determine number of sample rows (based on the column with the most samples, up to 10)
        const maxSamples = sourceTable.columns.reduce((max, c) => 
            Math.max(max, c.sampleValues?.length || 0), 0
        );
        const rowCount = Math.min(maxSamples, 10);
        
        if (rowCount === 0) {
            results.push({
                sourceTableId: sourceTable.id,
                rows: [],
                mappedColumns: tableMappings.length,
                totalColumns: targetTable.columns.length,
                unmappedTargetColumns: []
            });
            return;
        }

        const unifiedRows: UnifiedRow[] = [];
        const mappedTargetCols = new Set<string>();

        for (let i = 0; i < rowCount; i++) {
            const row: UnifiedRow = {};
            
            // Initialize all target columns with null
            targetTable.columns.forEach(targetCol => {
                row[targetCol.name] = null;
            });

            // Apply Mappings
            tableMappings.forEach(mapping => {
                const sourceCol = sourceTable.columns.find(c => c.id === mapping.sourceColumnId);
                const targetCol = findTargetColumn(targetTable, mapping.targetColumnId);

                if (sourceCol && targetCol) {
                    mappedTargetCols.add(targetCol.name);
                    const rawValue = sourceCol.sampleValues?.[i];
                    
                    if (rawValue === undefined || rawValue === null || rawValue === '') {
                        row[targetCol.name] = null;
                        return;
                    }
                    
                    let transformedValue: any = rawValue;

                    // Apply Transformations (Simulation)
                    if (mapping.transformation.type === 'unit_conversion' && mapping.transformation.expression) {
                        const valNum = parseFloat(String(rawValue));
                        if (!isNaN(valNum)) {
                            const expr = mapping.transformation.expression.toLowerCase();
                            if (expr.includes('psi_to_bar')) {
                                transformedValue = (valNum * 0.0689476).toFixed(4);
                            } else if (expr.includes('bar_to_psi')) {
                                transformedValue = (valNum * 14.5038).toFixed(2);
                            } else if (expr.includes('f_to_c') || expr.includes('fahrenheit')) {
                                transformedValue = ((valNum - 32) * 5/9).toFixed(2);
                            } else if (expr.includes('c_to_f') || expr.includes('celsius')) {
                                transformedValue = (valNum * 9/5 + 32).toFixed(2);
                            } else if (expr.includes('ft_to_m') || expr.includes('feet_to_meters')) {
                                transformedValue = (valNum * 0.3048).toFixed(2);
                            } else if (expr.includes('m_to_ft') || expr.includes('meters_to_feet')) {
                                transformedValue = (valNum * 3.28084).toFixed(2);
                            } else {
                                // Try to evaluate simple expressions like "* 0.5"
                                try {
                                    const match = expr.match(/\*\s*([\d.]+)/);
                                    if (match) {
                                        transformedValue = (valNum * parseFloat(match[1])).toFixed(4);
                                    }
                                } catch (e) {
                                    // Keep original value
                                }
                            }
                        }
                    } else if (mapping.transformation.type === 'custom' && mapping.transformation.expression) {
                        const expr = mapping.transformation.expression.toLowerCase();
                        if (expr.includes('upper')) {
                            transformedValue = String(rawValue).toUpperCase();
                        } else if (expr.includes('lower')) {
                            transformedValue = String(rawValue).toLowerCase();
                        } else if (expr.includes('trim')) {
                            transformedValue = String(rawValue).trim();
                        }
                    }

                    row[targetCol.name] = transformedValue;
                } else {
                    // Debug: log why mapping failed
                    if (!sourceCol) {
                        console.warn(`[Unification] Source column not found: ${mapping.sourceColumnId}`);
                    }
                    if (!targetCol) {
                        console.warn(`[Unification] Target column not found: ${mapping.targetColumnId}`, {
                            availableTargets: targetTable.columns.map(c => ({ id: c.id, name: c.name }))
                        });
                    }
                }
            });

            // Add Metadata (Simulating NiFi/Spark metadata)
            row['_source_system'] = sourceTable.name;
            row['_ingest_time'] = new Date().toISOString();

            unifiedRows.push(row);
        }

        const unmappedTargetColumns = targetTable.columns
            .filter(c => !mappedTargetCols.has(c.name))
            .map(c => c.name);

        console.log(`[Unification] Result for "${sourceTable.name}":`, {
            rows: unifiedRows.length,
            mappedColumns: mappedTargetCols.size,
            unmappedColumns: unmappedTargetColumns.length
        });

        results.push({
            sourceTableId: sourceTable.id,
            rows: unifiedRows,
            mappedColumns: mappedTargetCols.size,
            totalColumns: targetTable.columns.length,
            unmappedTargetColumns
        });
    });

    return results;
};
