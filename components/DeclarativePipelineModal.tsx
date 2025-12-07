import React, { useState, useEffect, useMemo } from 'react';
import { TableDef, Mapping } from '../types';
import { EnhancedKnowledgeGraph } from '../services/enterpriseKnowledgeGraph';
import { 
  DeclarativePipelineSpec,
  UNIT_CONVERSIONS,
  getConceptValidations,
  declarativePipelineGenerator,
  generateDeclarativePipeline 
} from '../services/declarativePipeline';
import { compilePipeline, pySparkCompiler, sparkSqlCompiler } from '../services/pipelineCompiler';
import { 
  buildExecutionLineage, 
  ExecutionLineage, 
  addLineageToKnowledgeGraph,
  serializeLineage,
  lineageStore 
} from '../services/pipelineLineage';
import { sparkJobGenerator, GeneratedSparkJob } from '../services/sparkJobGenerator';
import { pipelineExporter } from '../services/pipelineExporter';
import { 
  X, 
  Code, 
  Play, 
  FileJson, 
  Download, 
  Copy, 
  CheckCircle, 
  AlertTriangle,
  Activity,
  GitBranch,
  Layers,
  Sparkles,
  Database,
  Zap,
  Clock,
  ChevronDown,
  ChevronRight,
  Eye,
  Settings,
  RefreshCw,
  FileCode,
  Cpu,
  Server
} from 'lucide-react';

interface DeclarativePipelineModalProps {
  sourceTables: TableDef[];
  targetSchema: TableDef | null;
  mappings: Mapping[];
  knowledgeGraph?: EnhancedKnowledgeGraph;
  onClose: () => void;
}

type TabType = 'spec' | 'pyspark' | 'sql' | 'spark-backend' | 'lineage';

export const DeclarativePipelineModal: React.FC<DeclarativePipelineModalProps> = ({
  sourceTables,
  targetSchema,
  mappings,
  knowledgeGraph,
  onClose
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('spec');
  const [pipelineSpec, setPipelineSpec] = useState<DeclarativePipelineSpec | null>(null);
  const [generatedPySpark, setGeneratedPySpark] = useState<string>('');
  const [generatedSQL, setGeneratedSQL] = useState<string>('');
  const [sparkBackendJob, setSparkBackendJob] = useState<GeneratedSparkJob | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);
  const [executionResult, setExecutionResult] = useState<any>(null);
  const [executionLineage, setExecutionLineage] = useState<ExecutionLineage | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  // Spark backend options
  const [sparkOutputFormat, setSparkOutputFormat] = useState<'delta' | 'parquet' | 'csv'>('delta');
  const [sparkWriteMode, setSparkWriteMode] = useState<'append' | 'overwrite' | 'merge'>('overwrite');
  const [sparkStorageTier, setSparkStorageTier] = useState<'bronze' | 'silver' | 'gold'>('silver');
  
  // Collapsible sections
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    transforms: true,
    validations: true,
    conversions: true,
    grain: true,
    lineage: true
  });

  // Generate spec on mount
  useEffect(() => {
    if (!targetSchema || mappings.length === 0) return;

    try {
      // Generate declarative pipeline spec from mappings
      const sourceTable = sourceTables[0];
      if (sourceTable && targetSchema) {
        // Build join plans from confirmed mappings (simplified - no joins for now)
        const joinPlans: { leftTable: string; rightTable: string; leftKey: string; rightKey: string; confidence: number; reasoning?: string }[] = [];
        
        const spec = generateDeclarativePipeline(
          sourceTables,
          mappings,
          joinPlans,
          knowledgeGraph || null,
          {
            targetSchemaId: targetSchema.id || 'custom',
            targetTableName: targetSchema.name,
            includeValidations: true,
            includeQualityRules: true,
            targetTableDef: targetSchema, // Pass TableDef for column ID lookup
          }
        );
        setPipelineSpec(spec);

        // Generate code
        const pysparkResult = compilePipeline(spec, 'pyspark');
        const sqlResult = compilePipeline(spec, 'sql');
        setGeneratedPySpark(pysparkResult.code);
        setGeneratedSQL(sqlResult.code);
        
        // Generate Spark backend job
        try {
          const sparkJob = sparkJobGenerator.compile(spec, {
            outputFormat: sparkOutputFormat,
            writeMode: sparkWriteMode,
            storageTier: sparkStorageTier,
            includeValidations: true,
            codeStyle: 'dataframe',
            verbose: true,
          });
          setSparkBackendJob(sparkJob);
        } catch (sparkErr) {
          console.warn('Spark job generation warning:', sparkErr);
        }
      }
    } catch (err) {
      console.error('Failed to generate pipeline spec:', err);
      setError('Failed to generate pipeline specification');
    }
  }, [sourceTables, targetSchema, mappings, knowledgeGraph, sparkOutputFormat, sparkWriteMode, sparkStorageTier]);

  const toggleSection = (section: string) => {
    setExpandedSections(prev => ({ ...prev, [section]: !prev[section] }));
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExecute = async () => {
    if (!pipelineSpec) return;
    
    setIsExecuting(true);
    setError(null);
    setExecutionResult(null);

    try {
      // Build input_paths from sourceTables
      const input_paths: Record<string, string> = {};
      sourceTables.forEach(table => {
        if (table.file) {
          // For File objects, we need to upload them first or use their name
          // For now, assume files are in the world_data directory
          const fileName = table.file.name || table.name;
          input_paths[table.name] = `../world_data/${fileName}`;
        }
      });

      const backendUrl = (import.meta as any).env?.VITE_INGESTION_API || 'http://localhost:8000';
      const response = await fetch(`${backendUrl}/api/pipeline/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spec: pipelineSpec,
          input_paths: input_paths,
          execute_mode: 'preview',
          preview_limit: 1000
        })
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Execution failed: ${response.status} ${response.statusText}${text ? ' - ' + text : ''}`);
      }

      const result = await response.json();
      setExecutionResult(result);

      // Create lineage record using the service function
      const lineage = buildExecutionLineage(
        pipelineSpec,
        {
          success: result.success !== false,
          rowCount: result.row_count || 0,
          columns: result.columns || [],
          validationResults: [],
          executionTimeMs: result.execution_time_ms || 0,
          warnings: result.warnings || [],
          errors: result.errors || [],
        },
        {
          executionMode: 'preview',
          executionEngine: 'spark',
        }
      );
      setExecutionLineage(lineage);
      
      // Store lineage
      lineageStore.save(lineage);

      // Save lineage to KG if available
      if (knowledgeGraph) {
        addLineageToKnowledgeGraph(knowledgeGraph, lineage);
      }

      setActiveTab('lineage');
    } catch (err: any) {
      console.error('Pipeline execution failed:', err);
      setError(err.message || 'Pipeline execution failed');
    } finally {
      setIsExecuting(false);
    }
  };

  const handleSaveSpec = () => {
    if (!pipelineSpec) return;
    const specJson = JSON.stringify(pipelineSpec, null, 2);
    handleDownload(specJson, `pipeline_spec_${pipelineSpec.id}.json`);
  };

  const renderSpecViewer = () => {
    if (!pipelineSpec) {
      return (
        <div className="flex items-center justify-center h-64 text-slate-400">
          No pipeline specification generated
        </div>
      );
    }

    return (
      <div className="space-y-4">
        {/* Header Info */}
        <div className="bg-slate-800/50 rounded-lg p-4 border border-slate-700">
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="text-xs text-slate-500 uppercase">Pipeline ID</label>
              <p className="text-sm text-white font-mono">{pipelineSpec.id}</p>
            </div>
            <div>
              <label className="text-xs text-slate-500 uppercase">Source Tables</label>
              <p className="text-sm text-white">
                {pipelineSpec.sourceTables?.map(t => t.name).join(', ') || 'None'}
              </p>
            </div>
            <div>
              <label className="text-xs text-slate-500 uppercase">Target Schema</label>
              <p className="text-sm text-emerald-400">{pipelineSpec.targetSchema || pipelineSpec.targetTable}</p>
            </div>
          </div>
          
          {/* Ontology Info */}
          {(pipelineSpec.tableOntology || pipelineSpec.grain) && (
            <div className="mt-4 pt-4 border-t border-slate-700 grid grid-cols-2 gap-4">
              <div className="flex items-center gap-2">
                <Layers size={14} className="text-purple-400" />
                <span className="text-xs text-slate-400">Ontology Type:</span>
                <span className="text-sm text-purple-300">{pipelineSpec.tableOntology || 'Unknown'}</span>
              </div>
              <div className="flex items-center gap-2">
                <Database size={14} className="text-blue-400" />
                <span className="text-xs text-slate-400">Grain:</span>
                <span className="text-sm text-blue-300">{pipelineSpec.grain || 'Unknown'}</span>
              </div>
            </div>
          )}
        </div>

        {/* Transformations */}
        <div className="bg-slate-800/50 rounded-lg border border-slate-700 overflow-hidden">
          <button
            onClick={() => toggleSection('transforms')}
            className="w-full flex items-center justify-between p-3 hover:bg-slate-700/50 transition-colors"
          >
            <div className="flex items-center gap-2 text-white font-medium">
              <Sparkles size={16} className="text-amber-400" />
              Transformations ({pipelineSpec.transformations.length})
            </div>
            {expandedSections.transforms ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </button>
          
          {expandedSections.transforms && (
            <div className="p-3 pt-0 space-y-2 max-h-64 overflow-y-auto">
              {pipelineSpec.transformations.map((t, i) => (
                <div key={i} className="flex items-start gap-3 p-2 bg-slate-900 rounded border border-slate-800">
                  <div className="w-6 h-6 rounded bg-amber-500/20 flex items-center justify-center text-amber-400 text-xs shrink-0">
                    {i + 1}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs text-slate-500">{t.sourceTable}.</span>
                      <span className="text-sm text-slate-300 font-mono">{t.sourceColumn}</span>
                      <span className="text-slate-600">→</span>
                      <span className="text-sm text-emerald-400 font-mono">{t.targetColumn}</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <span className="px-1.5 py-0.5 bg-blue-500/20 text-blue-300 text-xs rounded">
                        {t.logic}
                      </span>
                      {t.conceptName && (
                        <span className="px-1.5 py-0.5 bg-purple-500/20 text-purple-300 text-xs rounded">
                          {t.conceptName}
                        </span>
                      )}
                      {t.unitConversion && (
                        <span className="px-1.5 py-0.5 bg-amber-500/20 text-amber-300 text-xs rounded">
                          {t.unitConversion.from} → {t.unitConversion.to}
                        </span>
                      )}
                      <span className="px-1.5 py-0.5 bg-slate-700 text-slate-400 text-xs rounded">
                        {Math.round(t.confidence * 100)}%
                      </span>
                    </div>
                    {t.expression && (
                      <code className="block mt-1 text-xs text-slate-400 bg-slate-950 p-1 rounded font-mono">
                        {t.expression}
                      </code>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Validations */}
        {pipelineSpec.validations && pipelineSpec.validations.length > 0 && (
          <div className="bg-slate-800/50 rounded-lg border border-slate-700 overflow-hidden">
            <button
              onClick={() => toggleSection('validations')}
              className="w-full flex items-center justify-between p-3 hover:bg-slate-700/50 transition-colors"
            >
              <div className="flex items-center gap-2 text-white font-medium">
                <CheckCircle size={16} className="text-emerald-400" />
                Validations ({pipelineSpec.validations.length})
              </div>
              {expandedSections.validations ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </button>
            
            {expandedSections.validations && (
              <div className="p-3 pt-0 space-y-2">
                {pipelineSpec.validations.map((v, i) => (
                  <div key={i} className="flex items-center gap-3 p-2 bg-slate-900 rounded border border-slate-800">
                    <AlertTriangle size={14} className={v.severity === 'error' ? 'text-red-400' : 'text-amber-400'} />
                    <div className="flex-1">
                      <span className="text-sm text-slate-300">{v.column}</span>
                      <span className="text-slate-600 mx-2">|</span>
                      <span className="text-xs text-slate-400">{v.rule}</span>
                    </div>
                    <span className={`px-2 py-0.5 text-xs rounded ${
                      v.severity === 'error' ? 'bg-red-500/20 text-red-300' : 'bg-amber-500/20 text-amber-300'
                    }`}>
                      {v.severity}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Grain Aggregation */}
        {pipelineSpec.grainAggregation && (
          <div className="bg-slate-800/50 rounded-lg border border-slate-700 overflow-hidden">
            <button
              onClick={() => toggleSection('grain')}
              className="w-full flex items-center justify-between p-3 hover:bg-slate-700/50 transition-colors"
            >
              <div className="flex items-center gap-2 text-white font-medium">
                <Database size={16} className="text-blue-400" />
                Grain Aggregation
              </div>
              {expandedSections.grain ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </button>
            
            {expandedSections.grain && (
              <div className="p-3 pt-0">
                <div className="grid grid-cols-2 gap-4 mb-3">
                  <div>
                    <label className="text-xs text-slate-500 uppercase">Source Grain</label>
                    <p className="text-sm text-white">{pipelineSpec.grainAggregation.sourceGrain}</p>
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 uppercase">Target Grain</label>
                    <p className="text-sm text-emerald-400">{pipelineSpec.grainAggregation.targetGrain}</p>
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-500 uppercase">Group By Keys</label>
                  <div className="flex flex-wrap gap-1">
                    {pipelineSpec.grainAggregation.groupByKeys.map(key => (
                      <span key={key} className="px-2 py-1 bg-blue-500/20 text-blue-300 text-xs rounded font-mono">
                        {key}
                      </span>
                    ))}
                  </div>
                </div>
                {Object.keys(pipelineSpec.grainAggregation.aggregations).length > 0 && (
                  <div className="mt-3 space-y-1">
                    <label className="text-xs text-slate-500 uppercase">Aggregations</label>
                    <div className="grid grid-cols-2 gap-2">
                      {Object.entries(pipelineSpec.grainAggregation.aggregations).map(([col, agg]) => (
                        <div key={col} className="flex items-center justify-between p-2 bg-slate-900 rounded text-xs">
                          <span className="text-slate-300 font-mono">{col}</span>
                          <span className="text-amber-400">{agg}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Raw JSON */}
        <details className="bg-slate-800/50 rounded-lg border border-slate-700">
          <summary className="p-3 cursor-pointer hover:bg-slate-700/50 flex items-center gap-2 text-white font-medium">
            <FileJson size={16} className="text-cyan-400" />
            Raw JSON Specification
          </summary>
          <div className="p-3 pt-0">
            <pre className="p-3 bg-slate-950 rounded border border-slate-800 text-xs text-slate-300 font-mono overflow-auto max-h-64">
              {JSON.stringify(pipelineSpec, null, 2)}
            </pre>
          </div>
        </details>
      </div>
    );
  };

  const renderCodeViewer = (code: string, language: 'pyspark' | 'sql') => {
    return (
      <div className="h-full flex flex-col">
        <div className="flex items-center justify-between p-3 bg-slate-800/50 border-b border-slate-700">
          <div className="flex items-center gap-2">
            <Code size={16} className={language === 'pyspark' ? 'text-yellow-400' : 'text-blue-400'} />
            <span className="text-white font-medium">
              {language === 'pyspark' ? 'PySpark Code' : 'SQL Query'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => handleCopy(code)}
              className={`px-3 py-1.5 rounded text-sm font-medium transition-colors ${
                copied 
                  ? 'bg-green-500 text-white' 
                  : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
              }`}
            >
              {copied ? <CheckCircle size={14} /> : <Copy size={14} />}
              <span className="ml-1.5">{copied ? 'Copied!' : 'Copy'}</span>
            </button>
            <button
              onClick={() => handleDownload(code, `pipeline.${language === 'pyspark' ? 'py' : 'sql'}`)}
              className="px-3 py-1.5 bg-indigo-500 text-white rounded text-sm font-medium hover:bg-indigo-600 transition-colors flex items-center gap-1.5"
            >
              <Download size={14} />
              Download
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto">
          <pre className="p-4 text-sm font-mono text-slate-300 whitespace-pre">
            <code>{code}</code>
          </pre>
        </div>
      </div>
    );
  };
  
  const renderSparkBackendViewer = () => {
    if (!sparkBackendJob) {
      return (
        <div className="flex flex-col items-center justify-center h-64 text-slate-400">
          <Server size={48} className="mb-4 opacity-50" />
          <p>No Spark backend job generated</p>
          <p className="text-sm">Ensure pipeline spec is valid</p>
        </div>
      );
    }

    return (
      <div className="h-full flex flex-col">
        {/* Options Panel */}
        <div className="p-4 bg-slate-800/50 border-b border-slate-700">
          <div className="flex items-center gap-6">
            {/* Output Format */}
            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-400 uppercase">Output Format:</label>
              <select
                value={sparkOutputFormat}
                onChange={(e) => setSparkOutputFormat(e.target.value as 'delta' | 'parquet' | 'csv')}
                className="bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm text-white"
              >
                <option value="delta">Delta Lake</option>
                <option value="parquet">Parquet</option>
                <option value="csv">CSV</option>
              </select>
            </div>
            
            {/* Write Mode */}
            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-400 uppercase">Write Mode:</label>
              <select
                value={sparkWriteMode}
                onChange={(e) => setSparkWriteMode(e.target.value as 'append' | 'overwrite' | 'merge')}
                className="bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm text-white"
              >
                <option value="overwrite">Overwrite</option>
                <option value="append">Append</option>
                <option value="merge">Merge (Upsert)</option>
              </select>
            </div>
            
            {/* Storage Tier */}
            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-400 uppercase">Storage Tier:</label>
              <select
                value={sparkStorageTier}
                onChange={(e) => setSparkStorageTier(e.target.value as 'bronze' | 'silver' | 'gold')}
                className="bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm text-white"
              >
                <option value="bronze">Bronze (Raw)</option>
                <option value="silver">Silver (Cleaned)</option>
                <option value="gold">Gold (Curated)</option>
              </select>
            </div>
            
            {/* Complexity Badge */}
            <div className="ml-auto flex items-center gap-2">
              <span className="text-xs text-slate-400">Complexity:</span>
              <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                sparkBackendJob.complexity === 'simple' ? 'bg-green-500/20 text-green-300' :
                sparkBackendJob.complexity === 'medium' ? 'bg-yellow-500/20 text-yellow-300' :
                'bg-red-500/20 text-red-300'
              }`}>
                {sparkBackendJob.complexity?.toUpperCase()}
              </span>
            </div>
          </div>
        </div>
        
        {/* Instructions Panel */}
        <div className="p-4 bg-gradient-to-r from-orange-900/20 to-amber-900/20 border-b border-slate-700">
          <h4 className="text-sm font-medium text-orange-300 mb-2 flex items-center gap-2">
            <Zap size={14} />
            Deployment Instructions
          </h4>
          <ol className="text-xs text-slate-300 space-y-1 list-decimal list-inside">
            {sparkBackendJob.instructions.map((instruction, i) => (
              <li key={i}>{instruction}</li>
            ))}
          </ol>
        </div>
        
        {/* Submit Command */}
        <div className="p-4 bg-slate-900/50 border-b border-slate-700">
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-sm font-medium text-slate-300">Spark Submit Command</h4>
            <button
              onClick={() => handleCopy(sparkBackendJob.submitCommand)}
              className="px-2 py-1 bg-slate-700 text-slate-300 rounded text-xs hover:bg-slate-600"
            >
              <Copy size={12} />
            </button>
          </div>
          <pre className="p-3 bg-slate-950 rounded border border-slate-800 text-xs text-amber-300 font-mono overflow-x-auto">
            {sparkBackendJob.submitCommand}
          </pre>
        </div>
        
        {/* Action Buttons */}
        <div className="flex items-center gap-3 p-4 bg-slate-800/50 border-b border-slate-700">
          <button
            onClick={() => handleDownload(sparkBackendJob.mainScript, `${pipelineSpec?.targetTable || 'pipeline'}_job.py`)}
            className="flex items-center gap-2 px-4 py-2 bg-orange-600 hover:bg-orange-500 rounded text-white text-sm font-medium"
          >
            <Download size={14} />
            Download PySpark Job
          </button>
          <button
            onClick={() => handleDownload(sparkBackendJob.configJson, `${pipelineSpec?.targetTable || 'pipeline'}_config.json`)}
            className="flex items-center gap-2 px-4 py-2 bg-slate-600 hover:bg-slate-500 rounded text-white text-sm font-medium"
          >
            <FileJson size={14} />
            Download Config JSON
          </button>
          <button
            onClick={() => handleCopy(sparkBackendJob.mainScript)}
            className={`flex items-center gap-2 px-4 py-2 rounded text-sm font-medium ${
              copied ? 'bg-green-500 text-white' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
            }`}
          >
            {copied ? <CheckCircle size={14} /> : <Copy size={14} />}
            {copied ? 'Copied!' : 'Copy Code'}
          </button>
        </div>
        
        {/* Code View */}
        <div className="flex-1 overflow-auto">
          <pre className="p-4 text-xs font-mono text-slate-300 whitespace-pre bg-slate-950">
            <code>{sparkBackendJob.mainScript}</code>
          </pre>
        </div>
      </div>
    );
  };

  const renderLineageViewer = () => {
    if (!executionLineage) {
      return (
        <div className="flex flex-col items-center justify-center h-64 text-slate-400">
          <GitBranch size={48} className="mb-4 opacity-50" />
          <p>No execution lineage available</p>
          <p className="text-sm">Execute the pipeline to see lineage tracking</p>
        </div>
      );
    }

    // Generate simple lineage report
    const report = `
Pipeline Execution Report
========================
Execution ID: ${executionLineage.executionId}
Pipeline: ${executionLineage.pipelineName}
Status: ${executionLineage.status}
Started: ${executionLineage.startedAt}
Completed: ${executionLineage.completedAt}
Duration: ${executionLineage.durationMs}ms

Source Tables:
${executionLineage.sourceTables.map(t => `  - ${t.tableName} (${t.rowCount} rows)`).join('\n')}

Target Table:
  - ${executionLineage.targetTable.tableName} (${executionLineage.targetTable.rowCount} rows)

Column Lineage:
${executionLineage.columnLineage.map(c => `  ${c.sourceColumn} → ${c.targetColumn} (${c.transformationType})`).join('\n')}
    `.trim();

    return (
      <div className="space-y-4">
        {/* Execution Summary */}
        <div className="bg-slate-800/50 rounded-lg p-4 border border-slate-700">
          <div className="flex items-center gap-3 mb-4">
            <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${
              executionLineage.status === 'completed' ? 'bg-emerald-500/20' : 'bg-red-500/20'
            }`}>
              {executionLineage.status === 'completed' ? (
                <CheckCircle className="text-emerald-400" size={20} />
              ) : (
                <AlertTriangle className="text-red-400" size={20} />
              )}
            </div>
            <div>
              <h3 className="text-white font-bold">
                Execution {executionLineage.status === 'success' ? 'Successful' : 'Failed'}
              </h3>
              <p className="text-xs text-slate-400">{executionLineage.executionId}</p>
            </div>
          </div>
          
          <div className="grid grid-cols-4 gap-4">
            <div>
              <label className="text-xs text-slate-500 uppercase">Rows Read</label>
              <p className="text-lg text-white font-bold">
                {executionLineage.rowsRead?.toLocaleString() || 0}
              </p>
            </div>
            <div>
              <label className="text-xs text-slate-500 uppercase">Rows Written</label>
              <p className="text-lg text-white font-bold">
                {executionLineage.rowsWritten?.toLocaleString() || 0}
              </p>
            </div>
            <div>
              <label className="text-xs text-slate-500 uppercase">Duration</label>
              <p className="text-sm text-slate-300">
                {executionLineage.durationMs}ms
              </p>
            </div>
            <div>
              <label className="text-xs text-slate-500 uppercase">Started</label>
              <p className="text-sm text-slate-300">
                {new Date(executionLineage.startedAt).toLocaleTimeString()}
              </p>
            </div>
          </div>
        </div>

        {/* Source Tables Lineage */}
        <div className="bg-slate-800/50 rounded-lg border border-slate-700 overflow-hidden">
          <button
            onClick={() => toggleSection('lineage')}
            className="w-full flex items-center justify-between p-3 hover:bg-slate-700/50 transition-colors"
          >
            <div className="flex items-center gap-2 text-white font-medium">
              <GitBranch size={16} className="text-cyan-400" />
              Source Tables ({executionLineage.sourceTables.length})
            </div>
            {expandedSections.lineage ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </button>
          
          {expandedSections.lineage && (
            <div className="p-3 pt-0 space-y-2 max-h-64 overflow-y-auto">
              {executionLineage.sourceTables.map(table => (
                <div key={table.tableId} className="flex items-center gap-3 p-2 bg-slate-900 rounded border border-slate-800">
                  <div className="w-8 h-8 rounded flex items-center justify-center bg-blue-500/20">
                    <Database size={14} className="text-blue-400" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm text-white font-medium">{table.tableName}</p>
                    <p className="text-xs text-slate-400">{table.rowCount} rows, {table.columnsUsed.length} columns used</p>
                  </div>
                </div>
              ))}
              {/* Target Table */}
              <div className="flex items-center gap-3 p-2 bg-slate-900 rounded border border-emerald-800">
                <div className="w-8 h-8 rounded flex items-center justify-center bg-emerald-500/20">
                  <CheckCircle size={14} className="text-emerald-400" />
                </div>
                <div className="flex-1">
                  <p className="text-sm text-white font-medium">{executionLineage.targetTable.tableName}</p>
                  <p className="text-xs text-slate-400">{executionLineage.targetTable.rowCount} rows written</p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Lineage Report */}
        <details className="bg-slate-800/50 rounded-lg border border-slate-700">
          <summary className="p-3 cursor-pointer hover:bg-slate-700/50 flex items-center gap-2 text-white font-medium">
            <FileCode size={16} className="text-cyan-400" />
            Full Lineage Report
          </summary>
          <div className="p-3 pt-0">
            <pre className="p-3 bg-slate-950 rounded border border-slate-800 text-xs text-slate-300 font-mono overflow-auto max-h-64 whitespace-pre-wrap">
              {report}
            </pre>
          </div>
        </details>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div className="bg-slate-900 rounded-xl border border-slate-700 w-full max-w-6xl max-h-[90vh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-indigo-900/50 to-purple-900/50 border-b border-slate-700 flex items-center justify-between rounded-t-xl">
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              <Cpu size={24} className="text-indigo-400" />
              Declarative Pipeline Builder
            </h2>
            <p className="text-slate-400 text-sm mt-1">
              Concept-aware, ontology-driven pipeline with full lineage tracking
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={handleExecute}
              disabled={isExecuting || !pipelineSpec}
              className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500 disabled:from-gray-600 disabled:to-gray-600 rounded-lg text-white font-medium shadow-lg shadow-emerald-900/30 transition-all disabled:shadow-none"
            >
              {isExecuting ? (
                <>
                  <RefreshCw size={16} className="animate-spin" />
                  Executing...
                </>
              ) : (
                <>
                  <Play size={16} />
                  Execute Pipeline
                </>
              )}
            </button>
            <button
              onClick={handleSaveSpec}
              disabled={!pipelineSpec}
              className="flex items-center gap-2 px-4 py-2 bg-slate-700 hover:bg-slate-600 disabled:bg-slate-800 rounded-lg text-white font-medium transition-colors"
            >
              <Download size={16} />
              Save Spec
            </button>
            <button
              onClick={onClose}
              className="text-slate-400 hover:text-white text-2xl p-1"
            >
              <X size={24} />
            </button>
          </div>
        </div>

        {/* Error Banner */}
        {error && (
          <div className="px-6 py-3 bg-red-900/30 border-b border-red-700/50 flex items-center gap-3">
            <AlertTriangle className="text-red-400" size={18} />
            <span className="text-red-300">{error}</span>
            <button
              onClick={() => setError(null)}
              className="ml-auto text-red-400 hover:text-red-300"
            >
              <X size={16} />
            </button>
          </div>
        )}

        {/* Tabs */}
        <div className="flex border-b border-slate-700 bg-slate-800/50">
          {[
            { id: 'spec' as TabType, label: 'Specification', icon: FileJson, color: 'cyan' },
            { id: 'pyspark' as TabType, label: 'PySpark Code', icon: Code, color: 'yellow' },
            { id: 'sql' as TabType, label: 'SQL', icon: Database, color: 'blue' },
            { id: 'spark-backend' as TabType, label: 'Spark Backend', icon: Server, color: 'orange' },
            { id: 'lineage' as TabType, label: 'Lineage', icon: GitBranch, color: 'purple' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-6 py-3 text-sm font-medium transition-all border-b-2 ${
                activeTab === tab.id
                  ? `text-${tab.color}-400 border-${tab.color}-400 bg-slate-800/80`
                  : 'text-slate-400 border-transparent hover:text-white hover:bg-slate-800/50'
              }`}
            >
              <tab.icon size={16} />
              {tab.label}
              {tab.id === 'lineage' && executionLineage && (
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              )}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto p-6">
          {activeTab === 'spec' && renderSpecViewer()}
          {activeTab === 'pyspark' && renderCodeViewer(generatedPySpark, 'pyspark')}
          {activeTab === 'sql' && renderCodeViewer(generatedSQL, 'sql')}
          {activeTab === 'spark-backend' && renderSparkBackendViewer()}
          {activeTab === 'lineage' && renderLineageViewer()}
        </div>

        {/* Footer Stats */}
        <div className="px-6 py-3 bg-slate-800/50 border-t border-slate-700 flex items-center justify-between text-xs text-slate-400">
          <div className="flex items-center gap-6">
            <span className="flex items-center gap-1.5">
              <Sparkles size={12} className="text-amber-400" />
              {pipelineSpec?.transformations.length || 0} Transformations
            </span>
            <span className="flex items-center gap-1.5">
              <CheckCircle size={12} className="text-emerald-400" />
              {pipelineSpec?.validations?.length || 0} Validations
            </span>
            {pipelineSpec?.ontology && (
              <span className="flex items-center gap-1.5">
                <Layers size={12} className="text-purple-400" />
                {pipelineSpec.ontology.type} / {pipelineSpec.ontology.grain}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Clock size={12} />
            Generated {new Date().toLocaleTimeString()}
          </div>
        </div>
      </div>
    </div>
  );
};

export default DeclarativePipelineModal;
