/**
 * Pipeline Runner Component
 * 
 * ONE-CLICK autonomous pipeline execution:
 * - Runs full pipeline automatically
 * - Shows decision report
 * - Displays unified output table
 * - Allows CSV download
 */

import React, { useState } from 'react';
import { TableDef } from '../types';
import { PipelineResult, PipelineReport, runAutoPipeline, PipelineOptions } from '../services/pipelineEngine';
import Papa from 'papaparse';

interface PipelineRunnerProps {
  sourceTables: TableDef[];
  targetSchema: TableDef | null;
  onClose: () => void;
}

export const PipelineRunner: React.FC<PipelineRunnerProps> = ({
  sourceTables,
  targetSchema,
  onClose
}) => {
  const [status, setStatus] = useState<'idle' | 'loading' | 'parsing' | 'running' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<PipelineResult | null>(null);
  const [options, setOptions] = useState<PipelineOptions>({
    autoJoin: true,
    autoMap: true,
    autoClean: true,
    fillNulls: 'none',
    deduplicateBy: null,
    dateFormat: 'YYYY-MM-DD'
  });

  // Parse all source files to get full data
  const parseAllFiles = async (): Promise<Map<string, any[][]>> => {
    const rawData = new Map<string, any[][]>();

    for (const table of sourceTables) {
      if (table.file) {
        setProgress(prev => prev + (30 / sourceTables.length));
        
        const data = await new Promise<any[][]>((resolve, reject) => {
          Papa.parse(table.file!, {
            header: false,
            skipEmptyLines: true,
            complete: (results) => {
              // Skip header row, return data rows
              const rows = results.data.slice(1) as any[][];
              resolve(rows);
            },
            error: reject
          });
        });

        rawData.set(table.id, data);
      }
    }

    return rawData;
  };

  const runPipeline = async () => {
    if (!targetSchema) {
      alert('Please select a target schema first');
      return;
    }

    if (sourceTables.length === 0) {
      alert('Please upload source files first');
      return;
    }

    try {
      setStatus('parsing');
      setProgress(10);

      // Step 1: Parse all files
      const rawData = await parseAllFiles();
      setProgress(40);

      // Step 2: Run pipeline
      setStatus('running');
      const pipelineResult = await runAutoPipeline(
        sourceTables,
        targetSchema,
        rawData,
        options
      );
      setProgress(100);

      setResult(pipelineResult);
      setStatus(pipelineResult.success ? 'done' : 'error');

    } catch (error: any) {
      console.error('Pipeline failed:', error);
      setStatus('error');
      setResult({
        success: false,
        data: [],
        columns: [],
        report: {
          summary: { inputTables: 0, inputRows: 0, inputColumns: 0, outputRows: 0, outputColumns: 0, executionTimeMs: 0, overallConfidence: 0 },
          joinPlan: [],
          mappingDecisions: [],
          cleaningActions: [],
          unmappedSourceColumns: [],
          unmappedTargetColumns: [],
          warnings: [],
          errors: [error.message || 'Unknown error'],
          qualityMetrics: { completeness: 0, validity: 0, duplicates: 0, nullsRemaining: 0 }
        }
      });
    }
  };

  const downloadCSV = () => {
    if (!result || result.data.length === 0) return;

    const csv = Papa.unparse(result.data);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `unified_output_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const downloadReport = () => {
    if (!result) return;

    const reportJson = JSON.stringify(result.report, null, 2);
    const blob = new Blob([reportJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `pipeline_report_${new Date().toISOString().split('T')[0]}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4 overflow-auto">
      <div className="bg-gray-800 rounded-xl w-full max-w-6xl max-h-[95vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-gray-900 p-4 border-b border-gray-700 flex justify-between items-center">
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              🚀 Autonomous Pipeline Runner
            </h2>
            <p className="text-sm text-gray-400">
              One-click data unification with full decision report
            </p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-white text-2xl">&times;</button>
        </div>

        <div className="flex-1 overflow-auto p-4">
          {/* Config Panel (only show before running) */}
          {status === 'idle' && (
            <div className="space-y-6">
              {/* Input Summary */}
              <div className="bg-gray-700/50 rounded-lg p-4">
                <h3 className="text-lg font-semibold text-white mb-3">📥 Input Summary</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-sm text-gray-400">Source Tables</p>
                    <ul className="mt-2 space-y-1">
                      {sourceTables.map(t => (
                        <li key={t.id} className="text-sm text-gray-200 flex items-center gap-2">
                          <span className="text-green-400">✓</span>
                          {t.name} ({t.columns.length} cols, ~{t.rowCount} rows)
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="text-sm text-gray-400">Target Schema</p>
                    <p className="text-lg text-cyan-400 font-mono mt-2">
                      {targetSchema?.name || 'Not selected'}
                    </p>
                    {targetSchema && (
                      <p className="text-sm text-gray-500">{targetSchema.columns.length} columns</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Options */}
              <div className="bg-gray-700/50 rounded-lg p-4">
                <h3 className="text-lg font-semibold text-white mb-3">⚙️ Pipeline Options</h3>
                <div className="grid grid-cols-3 gap-4">
                  <label className="flex items-center gap-2 text-sm text-gray-200">
                    <input
                      type="checkbox"
                      checked={options.autoJoin}
                      onChange={e => setOptions({ ...options, autoJoin: e.target.checked })}
                      className="rounded"
                    />
                    Auto-detect Joins
                  </label>
                  <label className="flex items-center gap-2 text-sm text-gray-200">
                    <input
                      type="checkbox"
                      checked={options.autoMap}
                      onChange={e => setOptions({ ...options, autoMap: e.target.checked })}
                      className="rounded"
                    />
                    Auto-map Columns
                  </label>
                  <label className="flex items-center gap-2 text-sm text-gray-200">
                    <input
                      type="checkbox"
                      checked={options.autoClean}
                      onChange={e => setOptions({ ...options, autoClean: e.target.checked })}
                      className="rounded"
                    />
                    Auto-clean Data
                  </label>
                </div>

                <div className="mt-4">
                  <label className="block text-sm text-gray-400 mb-1">Fill Null Strategy</label>
                  <select
                    value={options.fillNulls}
                    onChange={e => setOptions({ ...options, fillNulls: e.target.value as any })}
                    className="bg-gray-600 border border-gray-500 rounded px-3 py-2 text-white text-sm"
                  >
                    <option value="none">Keep Nulls</option>
                    <option value="zero">Fill with 0</option>
                    <option value="mean">Fill with Mean</option>
                  </select>
                </div>
              </div>

              {/* Run Button */}
              <button
                onClick={runPipeline}
                disabled={!targetSchema || sourceTables.length === 0}
                className="w-full py-4 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-500 hover:to-emerald-500 disabled:from-gray-600 disabled:to-gray-600 rounded-lg text-white font-bold text-lg transition-all"
              >
                🚀 Run Pipeline Automatically
              </button>
            </div>
          )}

          {/* Progress */}
          {(status === 'parsing' || status === 'running') && (
            <div className="flex flex-col items-center justify-center py-20">
              <div className="w-64 h-2 bg-gray-700 rounded-full overflow-hidden mb-4">
                <div
                  className="h-full bg-gradient-to-r from-blue-500 to-cyan-500 transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <p className="text-lg text-white">
                {status === 'parsing' ? '📂 Parsing source files...' : '⚡ Executing pipeline...'}
              </p>
              <p className="text-sm text-gray-400 mt-2">{Math.round(progress)}%</p>
            </div>
          )}

          {/* Results */}
          {(status === 'done' || status === 'error') && result && (
            <div className="space-y-6">
              {/* Summary Banner */}
              <div className={`rounded-lg p-6 ${result.success ? 'bg-green-900/30 border border-green-500' : 'bg-red-900/30 border border-red-500'}`}>
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-2xl font-bold text-white flex items-center gap-3">
                      {result.success ? '✅ Pipeline Completed' : '❌ Pipeline Failed'}
                    </h3>
                    <p className="text-gray-300 mt-1">
                      {result.report.summary.inputRows.toLocaleString()} input rows → {result.report.summary.outputRows.toLocaleString()} output rows
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-3xl font-bold text-white">
                      {Math.round(result.report.summary.overallConfidence * 100)}%
                    </p>
                    <p className="text-sm text-gray-400">Overall Confidence</p>
                  </div>
                </div>

                {/* Quick Stats */}
                <div className="grid grid-cols-5 gap-4 mt-4">
                  <StatBox label="Execution Time" value={`${result.report.summary.executionTimeMs}ms`} />
                  <StatBox label="Joins Detected" value={result.report.joinPlan.length.toString()} />
                  <StatBox label="Columns Mapped" value={result.report.mappingDecisions.length.toString()} />
                  <StatBox label="Completeness" value={`${Math.round(result.report.qualityMetrics.completeness * 100)}%`} />
                  <StatBox label="Warnings" value={result.report.warnings.length.toString()} color={result.report.warnings.length > 0 ? 'yellow' : 'green'} />
                </div>
              </div>

              {/* Decision Report */}
              <DecisionReport report={result.report} />

              {/* Data Preview */}
              <div className="bg-gray-700/50 rounded-lg p-4">
                <div className="flex justify-between items-center mb-3">
                  <h3 className="text-lg font-semibold text-white">📊 Output Preview (first 100 rows)</h3>
                  <div className="flex gap-2">
                    <button
                      onClick={downloadCSV}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded text-white text-sm"
                    >
                      ⬇️ Download CSV
                    </button>
                    <button
                      onClick={downloadReport}
                      className="px-4 py-2 bg-purple-600 hover:bg-purple-500 rounded text-white text-sm"
                    >
                      📄 Download Report
                    </button>
                  </div>
                </div>

                <div className="overflow-auto max-h-96 border border-gray-600 rounded">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-800 sticky top-0">
                      <tr>
                        {result.columns.slice(0, 15).map(col => (
                          <th key={col} className="px-3 py-2 text-left text-gray-300 font-mono text-xs whitespace-nowrap">
                            {col}
                          </th>
                        ))}
                        {result.columns.length > 15 && (
                          <th className="px-3 py-2 text-gray-500">+{result.columns.length - 15} more</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {result.data.slice(0, 100).map((row, i) => (
                        <tr key={i} className="border-t border-gray-700 hover:bg-gray-700/50">
                          {result.columns.slice(0, 15).map(col => (
                            <td key={col} className="px-3 py-2 text-gray-200 font-mono text-xs whitespace-nowrap">
                              {row[col] === null || row[col] === undefined ? (
                                <span className="text-gray-500 italic">null</span>
                              ) : (
                                String(row[col]).substring(0, 30)
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Run Again */}
              <button
                onClick={() => { setStatus('idle'); setResult(null); setProgress(0); }}
                className="w-full py-3 bg-gray-700 hover:bg-gray-600 rounded-lg text-white"
              >
                🔄 Configure & Run Again
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// --- Sub-components ---

const StatBox: React.FC<{ label: string; value: string; color?: string }> = ({ label, value, color = 'blue' }) => {
  const colorClasses = {
    blue: 'text-blue-400',
    green: 'text-green-400',
    yellow: 'text-yellow-400',
    red: 'text-red-400'
  };

  return (
    <div className="bg-gray-800/50 rounded p-3 text-center">
      <p className={`text-xl font-bold ${colorClasses[color as keyof typeof colorClasses] || 'text-white'}`}>{value}</p>
      <p className="text-xs text-gray-400">{label}</p>
    </div>
  );
};

const DecisionReport: React.FC<{ report: PipelineReport }> = ({ report }) => {
  const [expanded, setExpanded] = useState<string | null>('joins');

  return (
    <div className="space-y-2">
      {/* Joins Section */}
      <CollapsibleSection
        title="🔗 Join Decisions"
        count={report.joinPlan.length}
        isOpen={expanded === 'joins'}
        onToggle={() => setExpanded(expanded === 'joins' ? null : 'joins')}
      >
        {report.joinPlan.length === 0 ? (
          <p className="text-gray-400 text-sm">No joins detected. Tables processed independently.</p>
        ) : (
          <div className="space-y-2">
            {report.joinPlan.map((join, i) => (
              <div key={i} className="bg-gray-800 rounded p-3">
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-cyan-400 font-mono">{join.leftTable}</span>
                  <span className="text-gray-500">.{join.leftKey}</span>
                  <span className="text-gray-400">↔</span>
                  <span className="text-cyan-400 font-mono">{join.rightTable}</span>
                  <span className="text-gray-500">.{join.rightKey}</span>
                  <span className={`ml-auto px-2 py-0.5 rounded text-xs ${
                    join.confidence > 0.7 ? 'bg-green-900 text-green-300' :
                    join.confidence > 0.4 ? 'bg-yellow-900 text-yellow-300' :
                    'bg-red-900 text-red-300'
                  }`}>
                    {Math.round(join.confidence * 100)}%
                  </span>
                </div>
                <p className="text-xs text-gray-400 mt-1">{join.reasoning}</p>
              </div>
            ))}
          </div>
        )}
      </CollapsibleSection>

      {/* Mappings Section */}
      <CollapsibleSection
        title="📍 Column Mapping Decisions"
        count={report.mappingDecisions.length}
        isOpen={expanded === 'mappings'}
        onToggle={() => setExpanded(expanded === 'mappings' ? null : 'mappings')}
      >
        <div className="max-h-64 overflow-auto space-y-1">
          {report.mappingDecisions.map((m, i) => (
            <div key={i} className="flex items-center gap-2 text-xs bg-gray-800 rounded px-3 py-2">
              <span className="text-gray-500">{m.sourceTable}.</span>
              <span className="text-blue-400 font-mono">{m.sourceColumn}</span>
              <span className="text-gray-500">→</span>
              <span className="text-green-400 font-mono">{m.targetColumn}</span>
              {m.transformationType !== 'direct' && (
                <span className="text-purple-400 text-xs">({m.transformationType})</span>
              )}
              <span className={`ml-auto px-2 py-0.5 rounded ${
                m.confidence > 0.8 ? 'bg-green-900/50 text-green-300' :
                m.confidence > 0.5 ? 'bg-yellow-900/50 text-yellow-300' :
                'bg-orange-900/50 text-orange-300'
              }`}>
                {Math.round(m.confidence * 100)}%
              </span>
            </div>
          ))}
        </div>
      </CollapsibleSection>

      {/* Unmapped Columns */}
      {(report.unmappedSourceColumns.length > 0 || report.unmappedTargetColumns.length > 0) && (
        <CollapsibleSection
          title="⚠️ Unmapped Columns"
          count={report.unmappedSourceColumns.length + report.unmappedTargetColumns.length}
          isOpen={expanded === 'unmapped'}
          onToggle={() => setExpanded(expanded === 'unmapped' ? null : 'unmapped')}
        >
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-sm text-gray-400 mb-2">Source columns not mapped:</p>
              <div className="flex flex-wrap gap-1">
                {report.unmappedSourceColumns.slice(0, 20).map(c => (
                  <span key={c} className="px-2 py-1 bg-gray-700 rounded text-xs text-gray-300">{c}</span>
                ))}
                {report.unmappedSourceColumns.length > 20 && (
                  <span className="text-gray-500 text-xs">+{report.unmappedSourceColumns.length - 20} more</span>
                )}
              </div>
            </div>
            <div>
              <p className="text-sm text-gray-400 mb-2">Target columns without source:</p>
              <div className="flex flex-wrap gap-1">
                {report.unmappedTargetColumns.slice(0, 20).map(c => (
                  <span key={c} className="px-2 py-1 bg-yellow-900/30 border border-yellow-700 rounded text-xs text-yellow-300">{c}</span>
                ))}
              </div>
            </div>
          </div>
        </CollapsibleSection>
      )}

      {/* Cleaning Actions */}
      {report.cleaningActions.length > 0 && (
        <CollapsibleSection
          title="🧹 Cleaning Actions"
          count={report.cleaningActions.length}
          isOpen={expanded === 'cleaning'}
          onToggle={() => setExpanded(expanded === 'cleaning' ? null : 'cleaning')}
        >
          {report.cleaningActions.map((action, i) => (
            <div key={i} className="bg-gray-800 rounded p-3 text-sm">
              <span className="text-purple-400">{action.action}</span>
              <span className="text-gray-500"> on </span>
              <span className="text-cyan-400 font-mono">{action.column}</span>
              <span className="text-gray-400 ml-2">({action.rowsAffected} rows affected)</span>
            </div>
          ))}
        </CollapsibleSection>
      )}

      {/* Warnings */}
      {report.warnings.length > 0 && (
        <div className="bg-yellow-900/20 border border-yellow-700 rounded-lg p-3">
          <p className="text-yellow-400 font-semibold mb-2">⚠️ Warnings ({report.warnings.length})</p>
          <ul className="space-y-1">
            {report.warnings.map((w, i) => (
              <li key={i} className="text-sm text-yellow-200">• {w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Errors */}
      {report.errors.length > 0 && (
        <div className="bg-red-900/20 border border-red-700 rounded-lg p-3">
          <p className="text-red-400 font-semibold mb-2">❌ Errors ({report.errors.length})</p>
          <ul className="space-y-1">
            {report.errors.map((e, i) => (
              <li key={i} className="text-sm text-red-200">• {e}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

const CollapsibleSection: React.FC<{
  title: string;
  count: number;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}> = ({ title, count, isOpen, onToggle, children }) => (
  <div className="bg-gray-700/50 rounded-lg overflow-hidden">
    <button
      onClick={onToggle}
      className="w-full px-4 py-3 flex items-center justify-between hover:bg-gray-700/70"
    >
      <span className="font-semibold text-white">{title}</span>
      <div className="flex items-center gap-2">
        <span className="px-2 py-0.5 bg-gray-600 rounded text-sm text-gray-300">{count}</span>
        <span className="text-gray-400">{isOpen ? '▼' : '▶'}</span>
      </div>
    </button>
    {isOpen && <div className="px-4 pb-4">{children}</div>}
  </div>
);

export default PipelineRunner;
