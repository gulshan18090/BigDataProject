import React, { useMemo, useState, useEffect } from 'react';
import { TableDef, Mapping } from '../types';
import { runUnificationPreview, UnificationResult } from '../services/unificationService';
import { STANDARD_CALCULATED_FIELDS } from '../services/mergeEngine';
import { PipelineEngine, JoinPlan } from '../services/pipelineEngine';
import { shouldUseBackend } from '../services/backendService';
import Papa from 'papaparse';
import { Table, Download, AlertTriangle, CheckCircle, Info, XCircle, Merge, GitMerge, Layers, Calculator, Loader2 } from 'lucide-react';

interface UnifiedPreviewProps {
    sourceTables: TableDef[];
    targetTable: TableDef;
    mappings: Mapping[];
}

type ViewMode = 'per-source' | 'merged';

// Result type for merged view (backend-compatible)
interface MergedResult {
    rows: Record<string, any>[];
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

export const UnifiedPreview: React.FC<UnifiedPreviewProps> = ({ sourceTables, targetTable, mappings }) => {
    const [viewMode, setViewMode] = useState<ViewMode>('merged');
    const [mergedResult, setMergedResult] = useState<MergedResult | null>(null);
    const [joinKeys, setJoinKeys] = useState<JoinPlan[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [backendUsed, setBackendUsed] = useState(false);
    
    // Per-source view (original behavior)
    const unifiedResults = useMemo(() => {
        return runUnificationPreview(sourceTables, targetTable, mappings);
    }, [sourceTables, targetTable, mappings]);

    // Merged view - now async with backend support
    useEffect(() => {
        const runMerge = async () => {
            if (sourceTables.length === 0 || !targetTable) {
                setMergedResult(null);
                setJoinKeys([]);
                return;
            }
            
            setIsLoading(true);
            
            try {
                // Parse source files to get raw data
                const rawData = new Map<string, any[][]>();
                
                for (const table of sourceTables) {
                    if (table.file) {
                        const data = await new Promise<any[][]>((resolve, reject) => {
                            Papa.parse(table.file!, {
                                header: false,
                                skipEmptyLines: true,
                                complete: (results) => {
                                    const rows = results.data.slice(1) as any[][];
                                    resolve(rows);
                                },
                                error: reject
                            });
                        });
                        rawData.set(table.id, data);
                    }
                }
                
                // Use PipelineEngine with backend offloading
                const engine = new PipelineEngine();
                await engine.loadInputData(sourceTables, rawData);
                engine.setTargetSchema(targetTable);
                
                // Detect joins (uses backend for large datasets)
                const detectedJoins = await engine.planJoins();
                setJoinKeys(detectedJoins);
                
                // Check if backend was used
                const totalRows = Array.from(rawData.values()).reduce((sum, rows) => sum + rows.length, 0);
                const usedBackend = await shouldUseBackend() && totalRows > 5000;
                setBackendUsed(usedBackend);
                
                // Execute merge (uses backend for large datasets)
                const mergedData = await engine.executeMerge(detectedJoins, [], {
                    autoJoin: true,
                    autoMap: true,
                    autoClean: false,
                    fillNulls: 'none',
                    deduplicateBy: null,
                    dateFormat: 'YYYY-MM-DD'
                });
                
                // Build result
                const columns = mergedData.length > 0 
                    ? Object.keys(mergedData[0]).filter(k => !k.startsWith('_'))
                    : targetTable.columns.map(c => c.name);
                
                const nullCounts: Record<string, number> = {};
                columns.forEach(col => {
                    nullCounts[col] = mergedData.filter(row => 
                        row[col] === null || row[col] === undefined
                    ).length;
                });
                
                setMergedResult({
                    rows: mergedData,
                    columns: ['id', ...columns, '_source'],
                    stats: {
                        totalRows: mergedData.length,
                        matchedRows: mergedData.filter(r => r._source).length,
                        unmatchedRows: 0,
                        nullCounts
                    },
                    joinReport: detectedJoins.map(j => ({
                        key: `${j.leftKey} = ${j.rightKey}`,
                        leftCount: rawData.get(j.leftTable)?.length || 0,
                        rightCount: rawData.get(j.rightTable)?.length || 0,
                        matchedCount: mergedData.length
                    }))
                });
                
            } catch (error) {
                console.error('[UnifiedPreview] Merge failed:', error);
                setMergedResult(null);
            } finally {
                setIsLoading(false);
            }
        };
        
        runMerge();
    }, [sourceTables, targetTable]);

    // Calculate mapping statistics
    const mappingStats = useMemo(() => {
        const confirmedMappings = mappings.filter(m => m.isConfirmed);
        const highConfidence = mappings.filter(m => m.confidence >= 0.9);
        const mediumConfidence = mappings.filter(m => m.confidence >= 0.7 && m.confidence < 0.9);
        const lowConfidence = mappings.filter(m => m.confidence < 0.7);
        
        return {
            total: mappings.length,
            confirmed: confirmedMappings.length,
            high: highConfidence.length,
            medium: mediumConfidence.length,
            low: lowConfidence.length
        };
    }, [mappings]);

    if (mappings.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center h-full text-slate-500 bg-slate-900">
                <AlertTriangle size={48} className="mb-4 text-amber-500 opacity-70" />
                <p className="text-lg font-medium text-white mb-2">No Mappings Created</p>
                <p className="text-sm max-w-md text-center">
                    Go to <strong className="text-purple-400">Step 2 (Schema)</strong> to select a target schema and click <strong className="text-indigo-400">Auto-Map All</strong>, 
                    or go to <strong className="text-blue-400">Step 3 (Canvas)</strong> to manually map columns.
                </p>
            </div>
        );
    }

    const handleDownloadMerged = () => {
        if (!mergedResult || mergedResult.rows.length === 0) return;
        
        const headers = mergedResult.columns.join(',');
        const csvContent = [
            headers,
            ...mergedResult.rows.map((row: any) => 
                mergedResult.columns.map(col => {
                    const v = row[col];
                    if (v === null || v === undefined) return '';
                    if (typeof v === 'string' && v.includes(',')) return `"${v}"`;
                    return v;
                }).join(',')
            )
        ].join('\n');

        const blob = new Blob([csvContent], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `unified_merged_${new Date().toISOString().slice(0,10)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const handleDownloadPerSource = (result: UnificationResult) => {
        if (result.rows.length === 0) return;
        
        const headers = Object.keys(result.rows[0]).join(',');
        const csvContent = [
            headers,
            ...result.rows.map((row: any) => 
                Object.values(row).map(v => {
                    if (v === null) return '';
                    if (typeof v === 'string' && (v as string).includes(',')) return `"${v}"`;
                    return v;
                }).join(',')
            )
        ].join('\n');

        const blob = new Blob([csvContent], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `unified_${result.sourceTableId}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    return (
        <div className="h-full flex flex-col bg-slate-900 p-6 overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between mb-4">
                <div>
                    <h2 className="text-xl font-bold text-white flex items-center gap-2">
                        <Table className="text-emerald-500" />
                        Unified Data Preview (Silver Layer)
                    </h2>
                    <p className="text-slate-400 text-sm mt-1">
                        {viewMode === 'merged' 
                            ? 'Tables merged on common keys into ONE output'
                            : 'Per-source transformation preview'}
                    </p>
                </div>
                
                {/* View Mode Toggle */}
                <div className="flex items-center gap-2">
                    <div className="flex bg-slate-800 rounded-lg p-1 border border-slate-700">
                        <button
                            onClick={() => setViewMode('merged')}
                            className={`flex items-center gap-2 px-3 py-1.5 rounded text-xs font-medium transition-all ${
                                viewMode === 'merged' 
                                    ? 'bg-emerald-600 text-white shadow' 
                                    : 'text-slate-400 hover:text-white'
                            }`}
                        >
                            <GitMerge size={14} />
                            Merged Output
                        </button>
                        <button
                            onClick={() => setViewMode('per-source')}
                            className={`flex items-center gap-2 px-3 py-1.5 rounded text-xs font-medium transition-all ${
                                viewMode === 'per-source' 
                                    ? 'bg-blue-600 text-white shadow' 
                                    : 'text-slate-400 hover:text-white'
                            }`}
                        >
                            <Layers size={14} />
                            Per Source
                        </button>
                    </div>
                </div>
            </div>

            {/* Mapping Statistics Banner */}
            <div className="mb-4 p-4 bg-slate-800/50 rounded-lg border border-slate-700">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-6">
                        <div className="flex items-center gap-2">
                            <div className="w-3 h-3 rounded-full bg-blue-500" />
                            <span className="text-sm text-slate-300">
                                <strong className="text-white">{mappingStats.total}</strong> mappings
                            </span>
                        </div>
                        <div className="flex items-center gap-2">
                            <Merge size={14} className="text-purple-500" />
                            <span className="text-sm text-slate-300">
                                <strong className="text-purple-400">{sourceTables.length}</strong> source tables
                            </span>
                        </div>
                        {joinKeys.length > 0 && (
                            <div className="flex items-center gap-2">
                                <GitMerge size={14} className="text-emerald-500" />
                                <span className="text-sm text-slate-300">
                                    <strong className="text-emerald-400">{joinKeys.length}</strong> join keys detected
                                </span>
                            </div>
                        )}
                        {backendUsed && (
                            <div className="flex items-center gap-1 px-2 py-1 bg-purple-500/10 border border-purple-500/30 rounded text-xs text-purple-400">
                                ⚡ Backend
                            </div>
                        )}
                        <div className="flex items-center gap-2">
                            <Calculator size={14} className="text-amber-500" />
                            <span className="text-sm text-slate-300">
                                <strong className="text-amber-400">{STANDARD_CALCULATED_FIELDS.length}</strong> calculated fields
                            </span>
                        </div>
                    </div>
                    <div className="text-xs text-slate-500">
                        Target: <span className="text-indigo-400 font-medium">{targetTable.name}</span>
                    </div>
                </div>
                
                {/* Join Keys Info */}
                {joinKeys.length > 0 && viewMode === 'merged' && (
                    <div className="mt-3 pt-3 border-t border-slate-700">
                        <div className="text-xs text-slate-500 mb-2">Detected Join Keys:</div>
                        <div className="flex flex-wrap gap-2">
                            {joinKeys.slice(0, 5).map((key, idx) => (
                                <div key={idx} className="flex items-center gap-1 px-2 py-1 bg-slate-900 rounded text-xs">
                                    <span className="text-blue-400">{key.leftKey}</span>
                                    <span className="text-slate-600">=</span>
                                    <span className="text-purple-400">{key.rightKey}</span>
                                    <span className="text-slate-600 ml-1">({Math.round(key.confidence * 100)}%)</span>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {/* Content Area */}
            <div className="flex-1 overflow-auto border border-slate-800 rounded-lg bg-slate-950 shadow-inner">
                {viewMode === 'merged' ? (
                    /* MERGED VIEW - One unified table */
                    <div>
                        <div className="bg-slate-900/50 px-4 py-3 border-b border-slate-800 flex items-center justify-between sticky top-0 z-20">
                            <div className="flex items-center gap-4">
                                <div className="flex items-center gap-2">
                                    <GitMerge className="text-emerald-500" size={18} />
                                    <span className="text-sm font-semibold text-white">Merged Unified Table</span>
                                    {backendUsed && (
                                        <span className="px-1.5 py-0.5 bg-purple-500/20 text-purple-400 text-[10px] rounded">BACKEND</span>
                                    )}
                                </div>
                                {isLoading && (
                                    <div className="flex items-center gap-2 text-blue-400 text-sm">
                                        <Loader2 size={14} className="animate-spin" />
                                        Processing...
                                    </div>
                                )}
                                {!isLoading && mergedResult && (
                                    <>
                                        <span className="text-xs text-slate-500">
                                            {mergedResult.stats.totalRows} rows × {mergedResult.columns.length} columns
                                        </span>
                                        {mergedResult.joinReport.length > 0 && (
                                            <div className="flex items-center gap-1 px-2 py-1 bg-emerald-500/10 rounded text-xs text-emerald-400">
                                                <CheckCircle size={12} />
                                                {mergedResult.joinReport.length} JOIN(s) applied
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                            <button 
                                onClick={handleDownloadMerged}
                                disabled={!mergedResult || mergedResult.rows.length === 0 || isLoading}
                                className="flex items-center gap-1 text-xs bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 rounded font-medium transition-colors disabled:opacity-50"
                            >
                                <Download size={12} /> Download Unified CSV
                            </button>
                        </div>
                        
                        {isLoading ? (
                            <div className="p-16 text-center">
                                <Loader2 size={48} className="mx-auto mb-4 text-blue-500 animate-spin" />
                                <p className="text-slate-400">Processing data{backendUsed ? ' via backend' : ''}...</p>
                                <p className="text-xs text-slate-600 mt-1">Large datasets are processed on the server for better performance</p>
                            </div>
                        ) : mergedResult && mergedResult.rows.length > 0 ? (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse min-w-max">
                                    <thead className="bg-slate-900 sticky top-[53px] z-10">
                                        <tr>
                                            {mergedResult.columns.map(col => {
                                                const hasValue = mergedResult.rows.some(r => r[col] !== null && r[col] !== undefined);
                                                const isCalculated = STANDARD_CALCULATED_FIELDS.some(f => f.name === col);
                                                return (
                                                    <th key={col} className={`p-3 text-xs font-semibold border-b border-slate-800 whitespace-nowrap ${hasValue ? 'text-slate-300' : 'text-slate-600'}`}>
                                                        {col}
                                                        {isCalculated && <span className="ml-1 text-amber-500" title="Calculated field">⚡</span>}
                                                        {!hasValue && <span className="ml-1 text-red-500/50" title="No data">⚠</span>}
                                                    </th>
                                                );
                                            })}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-800/50">
                                        {mergedResult.rows.slice(0, 50).map((row, idx) => (
                                            <tr key={idx} className="hover:bg-slate-800/30 transition-colors">
                                                {mergedResult.columns.map(col => (
                                                    <td key={col} className="p-3 text-sm font-mono whitespace-nowrap">
                                                        {row[col] !== null && row[col] !== undefined ? (
                                                            <span className="text-slate-300">
                                                                {typeof row[col] === 'number' 
                                                                    ? row[col].toLocaleString(undefined, {maximumFractionDigits: 4})
                                                                    : String(row[col])}
                                                            </span>
                                                        ) : (
                                                            <span className="text-slate-700 italic">null</span>
                                                        )}
                                                    </td>
                                                ))}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                {mergedResult.rows.length > 50 && (
                                    <div className="p-4 text-center text-slate-500 text-sm border-t border-slate-800">
                                        Showing first 50 of {mergedResult.rows.length} rows. Download CSV for full data.
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="p-8 text-center text-slate-500">
                                <AlertTriangle className="mx-auto mb-2 text-amber-500/50" size={24} />
                                <p className="text-sm">No data to merge. Upload CSV files with data rows.</p>
                            </div>
                        )}
                        
                        {/* Join Report */}
                        {mergedResult && mergedResult.joinReport.length > 0 && (
                            <div className="p-4 bg-slate-900/30 border-t border-slate-800">
                                <div className="text-xs font-medium text-slate-400 mb-2">Join Operations:</div>
                                <div className="space-y-1">
                                    {mergedResult.joinReport.map((report, idx) => (
                                        <div key={idx} className="flex items-center gap-2 text-xs">
                                            <CheckCircle size={12} className="text-emerald-500" />
                                            <span className="text-slate-300">LEFT JOIN on</span>
                                            <code className="px-1.5 py-0.5 bg-slate-800 rounded text-blue-400">{report.key}</code>
                                            <span className="text-slate-500">
                                                ({report.leftCount} × {report.rightCount} → {report.matchedCount} rows)
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                ) : (
                    /* PER-SOURCE VIEW - Original behavior */
                    unifiedResults.map((result) => {
                        const sourceTable = sourceTables.find(t => t.id === result.sourceTableId);
                        const coveragePercent = Math.round((result.mappedColumns / result.totalColumns) * 100);
                        
                        return (
                            <div key={result.sourceTableId} className="mb-8 last:mb-0">
                                <div className="bg-slate-900/50 px-4 py-2 border-b border-slate-800 flex items-center justify-between sticky top-0 z-20">
                                    <div className="flex items-center gap-4">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-bold text-blue-400 uppercase tracking-wider">Source:</span>
                                            <span className="text-sm text-slate-200 font-medium">{sourceTable?.name}</span>
                                        </div>
                                        <div className="flex items-center gap-2 px-2 py-1 bg-slate-800 rounded text-xs">
                                            <span className={coveragePercent >= 70 ? 'text-emerald-400' : coveragePercent >= 40 ? 'text-amber-400' : 'text-red-400'}>
                                                {result.mappedColumns}/{result.totalColumns} columns ({coveragePercent}%)
                                            </span>
                                        </div>
                                    </div>
                                    <button 
                                        onClick={() => handleDownloadPerSource(result)}
                                        disabled={result.rows.length === 0}
                                        className="flex items-center gap-1 text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-2 py-1 rounded border border-slate-700 transition-colors disabled:opacity-50"
                                    >
                                        <Download size={12} /> Download CSV
                                    </button>
                                </div>
                                
                                {result.rows.length === 0 ? (
                                    <div className="p-8 text-center text-slate-500">
                                        <AlertTriangle className="mx-auto mb-2 text-amber-500/50" size={24} />
                                        <p className="text-sm">No sample data available</p>
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left border-collapse min-w-max">
                                            <thead className="bg-slate-900 sticky top-[41px] z-10">
                                                <tr>
                                                    {targetTable.columns.map(col => (
                                                        <th key={col.id} className="p-3 text-xs font-semibold text-slate-400 border-b border-slate-800 whitespace-nowrap">
                                                            {col.name}
                                                        </th>
                                                    ))}
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-800/50">
                                                {result.rows.map((row, idx) => (
                                                    <tr key={idx} className="hover:bg-slate-800/30 transition-colors">
                                                        {targetTable.columns.map(col => (
                                                            <td key={col.id} className="p-3 text-sm font-mono whitespace-nowrap">
                                                                {row[col.name] !== null && row[col.name] !== undefined ? (
                                                                    <span className="text-slate-300">{String(row[col.name])}</span>
                                                                ) : (
                                                                    <span className="text-slate-700 italic">null</span>
                                                                )}
                                                            </td>
                                                        ))}
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );
};
