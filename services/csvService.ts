
import Papa from 'papaparse';
import { TableDef, ColumnDef, DataType } from '../types';
import { metadataService, TableMetadata } from './metadataService';
import { 
  shouldUseBackend, 
  shouldOffloadToBackend, 
  processCSVViaBackend,
  CSVProcessResponse 
} from './backendService';

// Store generated metadata for each table
export const tableMetadataStore: Map<string, TableMetadata> = new Map();

// Size thresholds for backend offloading
const SIZE_THRESHOLDS = {
  ROW_THRESHOLD: 5000,      // Use backend if >5000 rows
  CELL_THRESHOLD: 100000,   // Use backend if >100k total cells
};

const inferType = (value: any): DataType => {
  if (!value) return DataType.UNKNOWN;
  if (!isNaN(Number(value))) return DataType.NUMBER;
  if (Date.parse(value)) return DataType.DATE;
  if (value.toLowerCase() === 'true' || value.toLowerCase() === 'false') return DataType.BOOLEAN;
  return DataType.STRING;
};

/**
 * Calculates a "Key Potential" score for a column.
 * Higher score = More likely to be part of a business key.
 */
const calculateKeyPotentialScore = (col: ColumnDef, totalRows: number): number => {
    // 1. Hard Constraint: Must not have nulls
    if ((col.stats?.nullCount || 0) > 0) return -999;

    const uniqueCount = col.stats?.uniqueCount || 0;
    const uniqueRatio = uniqueCount / totalRows;
    
    // Base Score: 0-100 based on uniqueness (Entropy)
    let score = uniqueRatio * 100;

    const nameLower = col.name.toLowerCase();
    
    // 2. Name Heuristics (Bonus)
    // "entity_id", "event_date", "measurement_time" are likely keys
    if (nameLower.includes('id') || nameLower.includes('code') || nameLower.includes('key') || nameLower.includes('no')) score += 25;
    if (nameLower.includes('name') || nameLower.includes('type') || nameLower.includes('zone')) score += 15;
    if (nameLower.includes('date') || nameLower.includes('time')) score += 10;

    // 3. Type Heuristics (Penalties)
    // Floating point numbers (measurements) often have high uniqueness but are rarely keys.
    // e.g. "Pressure" might have 1000 unique values in 1000 rows, but it's not a key.
    if (col.type === DataType.NUMBER) {
        const isIntegerLike = col.sampleValues.every(v => !v.includes('.') && !Number.isNaN(Number(v)));
        if (!isIntegerLike && !nameLower.includes('id')) {
             score -= 40; // Heavy penalty for floats unless they are named "id"
        }
    }
    
    if (col.type === DataType.BOOLEAN) score -= 50;

    return score;
};

/**
 * Checks if a combination of columns forms a unique key for the dataset
 */
export const checkUniqueness = (data: any[], colNames: string[]): boolean => {
    const seen = new Set<string>();
    for (const row of data) {
        // Create a composite key string: "Val1|Val2|Val3"
        const key = colNames.map(c => row[c]).join('|');
        if (seen.has(key)) return false;
        seen.add(key);
    }
    return true;
};

/**
 * Smart Primary Key Detection using Heuristic Search
 * @param limit - Number of top candidates to check (default 15 for speed, Infinity for deep scan)
 */
const detectPrimaryKey = (data: any[], columns: ColumnDef[], limit: number = 15): string[] => {
    const totalRows = data.length;
    if (totalRows === 0) return [];

    // 1. Filter & Score Candidates
    // Explicitly ignore 'row_id' to find business keys
    const candidates = columns.filter(c => c.name.toLowerCase() !== 'row_id');
    
    const scoredCandidates = candidates.map(c => ({
        col: c,
        score: calculateKeyPotentialScore(c, totalRows)
    })).filter(item => item.score > 0); // Filter out disqualified columns (nulls, etc)

    // Sort by likelihood (Desc)
    scoredCandidates.sort((a, b) => b.score - a.score);

    // Limit candidates based on mode (Fast vs Deep)
    const topCols = scoredCandidates.slice(0, limit).map(sc => sc.col);
    console.log(`PK Detection: Checking top ${topCols.length} candidates (Limit: ${limit})`);

    // --- LEVEL 1: Single Column Check ---
    for (const c of topCols) {
        if (c.stats?.uniqueCount === totalRows) return [c.name];
    }

    // --- LEVEL 2: Pair Check ---
    for (let i = 0; i < topCols.length; i++) {
        for (let j = i + 1; j < topCols.length; j++) {
            const c1 = topCols[i];
            const c2 = topCols[j];

            // Math Optimization: If product of unique values < totalRows, it CANNOT be unique.
            const maxPossibilities = (c1.stats?.uniqueCount || 0) * (c2.stats?.uniqueCount || 0);
            if (maxPossibilities < totalRows) continue;

            if (checkUniqueness(data, [c1.name, c2.name])) {
                return [c1.name, c2.name];
            }
        }
    }

    // --- LEVEL 3: Triple Check ---
    // Only run if pairs fail
    for (let i = 0; i < topCols.length; i++) {
        for (let j = i + 1; j < topCols.length; j++) {
            for (let k = j + 1; k < topCols.length; k++) {
                const c1 = topCols[i];
                const c2 = topCols[j];
                const c3 = topCols[k];

                const maxPossibilities = (c1.stats?.uniqueCount || 0) * (c2.stats?.uniqueCount || 0) * (c3.stats?.uniqueCount || 0);
                if (maxPossibilities < totalRows) continue;

                if (checkUniqueness(data, [c1.name, c2.name, c3.name])) {
                    return [c1.name, c2.name, c3.name];
                }
            }
        }
    }

    return [];
};

export const parseCSV = (file: File, type: 'SOURCE' | 'TARGET'): Promise<TableDef> => {
  return new Promise((resolve, reject) => {
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        if (results.meta.fields) {
            const rowCount = results.data.length;
            const columnCount = results.meta.fields.length;
            const tableId = `table_${file.name.replace(/\W/g, '')}_${Date.now()}`;
            
            // Check if we should offload to backend
            const totalCells = rowCount * columnCount;
            const useBackendProcessing = rowCount > SIZE_THRESHOLDS.ROW_THRESHOLD || 
                                         totalCells > SIZE_THRESHOLDS.CELL_THRESHOLD;
            
            console.log(`[CSVService] Parsing ${file.name}: ${rowCount} rows, ${columnCount} cols. ` +
                       `Backend: ${useBackendProcessing ? 'YES' : 'NO'}`);
            
            // Try backend processing for large files
            if (useBackendProcessing) {
              try {
                const headers = results.meta.fields || [];
                const rawRows = results.data.map((row: any) => headers.map(h => row[h]));
                
                const backendResult = await processCSVViaBackend(tableId, file.name, headers, rawRows);
                
                if (backendResult) {
                  // Convert backend response to TableDef
                  const columns: ColumnDef[] = backendResult.columns.map((col, index) => ({
                    id: col.id || `${type === 'SOURCE' ? 'src' : 'tgt'}_${file.name.replace(/\W/g, '')}_${index}`,
                    name: col.name,
                    type: mapBackendType(col.type),
                    tableName: file.name,
                    sampleValues: col.sampleValues,
                    stats: {
                      uniqueCount: col.stats.uniqueCount,
                      nullCount: col.stats.nullCount
                    }
                  }));
                  
                  console.log(`[CSVService] Backend processed: PK=${backendResult.primary_key.join(',')}, ` +
                             `Time=${backendResult.metadata.processingTimeMs}ms`);
                  
                  resolve({
                    id: tableId,
                    name: file.name,
                    columns,
                    type,
                    primaryKey: backendResult.primary_key,
                    rowCount: backendResult.row_count,
                    file: file,
                    sampleEntities: backendResult.sample_entities
                  });
                  return;
                }
              } catch (error) {
                console.warn('[CSVService] Backend processing failed, falling back to local:', error);
              }
            }
            
            // Local processing (fallback or small files)
            const columns: ColumnDef[] = results.meta.fields.map((field, index) => {
                const values = results.data.map((row: any) => row[field]);
                const nonNulls = values.filter(v => v !== null && v !== undefined && String(v).trim() !== '');
                const uniqueValues = new Set(nonNulls);
                const firstVal = nonNulls[0];

                return {
                    id: `${type === 'SOURCE' ? 'src' : 'tgt'}_${file.name.replace(/\W/g, '')}_${index}`,
                    name: field,
                    type: inferType(firstVal),
                    tableName: file.name,
                    sampleValues: nonNulls.slice(0, 10).map(String), // Increased to 10 samples
                    stats: {
                        uniqueCount: uniqueValues.size,
                        nullCount: rowCount - nonNulls.length
                    }
                };
            });

            const primaryKey = detectPrimaryKey(results.data, columns, 15); // Default to Fast Mode

            // Extract Sample Entities (Skeleton Graph)
            // Take the first 50 unique keys for visualization
            let sampleEntities: string[] = [];
            if (primaryKey.length > 0) {
                const keyCol = primaryKey[0]; // Use first part of composite key for visualization
                const allKeys = results.data.map((row: any) => row[keyCol]).filter(Boolean);
                sampleEntities = Array.from(new Set(allKeys)).slice(0, 50).map(String);
            }

            // --- GENERATE RICH METADATA FOR AI ---
            const headers = results.meta.fields || [];
            const rawRows = results.data.map((row: any) => headers.map(h => row[h]));
            
            try {
                const metadata = metadataService.generateTableMetadata(
                    tableId,
                    file.name,
                    file.name,
                    headers,
                    rawRows
                );
                tableMetadataStore.set(tableId, metadata);
                console.log(`[MetadataService] Generated metadata for ${file.name}:`, {
                    columns: metadata.columns.length,
                    correlations: metadata.correlations.strongCorrelations.length,
                });
            } catch (e) {
                console.warn(`[MetadataService] Failed to generate metadata:`, e);
            }

            resolve({
                id: tableId,
                name: file.name,
                columns,
                type,
                primaryKey,
                rowCount,
                file: file, // Store reference
                sampleEntities
            });
        } else {
            reject(new Error("No fields found in CSV"));
        }
      },
      error: (err) => reject(err)
    });
  });
};

/**
 * Map backend type string to DataType enum
 */
function mapBackendType(backendType: string): DataType {
  switch (backendType.toLowerCase()) {
    case 'number': return DataType.NUMBER;
    case 'date': return DataType.DATE;
    case 'boolean': return DataType.BOOLEAN;
    case 'string': return DataType.STRING;
    default: return DataType.UNKNOWN;
  }
}

/**
 * Re-parses the file and runs PK detection on ALL columns (limit: 1000)
 */
export const runDeepPrimaryKeyScan = (table: TableDef): Promise<string[]> => {
    return new Promise((resolve, reject) => {
        if (!table.file) {
            reject(new Error("Original file reference lost."));
            return;
        }
        
        Papa.parse(table.file, {
            header: true,
            skipEmptyLines: true,
            complete: (results) => {
                 const pk = detectPrimaryKey(results.data, table.columns, 1000); // Deep Mode
                 resolve(pk);
            },
            error: (err) => reject(err)
        });
    });
};
