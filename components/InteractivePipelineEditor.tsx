/**
 * PySpark Pipeline Generator
 * 
 * Generates PySpark code for data transformations:
 * - Detects join keys between tables
 * - Maps source columns to target schema
 * - Generates executable PySpark scripts
 * - Exports ready-to-run Spark jobs
 */

import React, { useState, useEffect, useMemo } from 'react';
import { Zap } from 'lucide-react';
import { TableDef, ColumnDef, Mapping, Transformation, DataType } from '../types';
import { 
  PipelineResult, 
  PipelineReport, 
  PipelineOptions,
  JoinPlan,
  MappingDecision,
  CleaningAction,
  PipelineEngine
} from '../services/pipelineEngine';
import { pySparkCompiler } from '../services/pipelineCompiler';
import { sparkJobGenerator } from '../services/sparkJobGenerator';
import { checkBackendHealth } from '../services/backendService';
import Papa from 'papaparse';

// ============================================================================
// TYPES
// ============================================================================

interface InteractivePipelineEditorProps {
  sourceTables: TableDef[];
  targetSchema: TableDef | null;
  onClose: () => void;
  onComplete?: (result: PipelineResult) => void;
}

type PipelineStep = 'overview' | 'joins' | 'mappings' | 'cleaning' | 'preview' | 'execute';

interface EditableJoin extends JoinPlan {
  isEnabled: boolean;
  isEdited: boolean;
}

interface EditableMapping extends MappingDecision {
  id: string;
  isEnabled: boolean;
  isEdited: boolean;
  isManual: boolean;
}

interface EditableCleaning {
  id: string;
  column: string;
  action: string;
  before: string;
  after: string;
  rowsAffected: number;
  isEnabled: boolean;
}

interface PipelineConfiguration {
  joins: EditableJoin[];
  mappings: EditableMapping[];
  cleaning: EditableCleaning[];
  options: PipelineOptions;
}

// ============================================================================
// MAIN COMPONENT
// ============================================================================

export const InteractivePipelineEditor: React.FC<InteractivePipelineEditorProps> = ({
  sourceTables,
  targetSchema,
  onClose,
  onComplete
}) => {
  // Current step in the pipeline editor
  const [currentStep, setCurrentStep] = useState<PipelineStep>('overview');
  
  // Pipeline configuration (editable)
  const [config, setConfig] = useState<PipelineConfiguration>({
    joins: [],
    mappings: [],
    cleaning: [],
    options: {
      autoJoin: true,
      autoMap: true,
      autoClean: true,
      fillNulls: 'none',
      deduplicateBy: null,
      dateFormat: 'YYYY-MM-DD'
    }
  });

  // Data and results
  const [rawData, setRawData] = useState<Map<string, any[][]>>(new Map());
  const [previewData, setPreviewData] = useState<Record<string, any>[]>([]);
  const [result, setResult] = useState<PipelineResult | null>(null);
  
  // UI state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [analysisComplete, setAnalysisComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Steps configuration
  const steps: { id: PipelineStep; label: string; icon: string }[] = [
    { id: 'overview', label: 'Overview', icon: '📋' },
    { id: 'joins', label: 'Join Keys', icon: '🔗' },
    { id: 'mappings', label: 'Mappings', icon: '📍' },
    { id: 'cleaning', label: 'Cleaning', icon: '🧹' },
    { id: 'preview', label: 'Preview', icon: '👁️' },
    { id: 'execute', label: 'Execute', icon: '🚀' }
  ];

  // ==========================================================================
  // ANALYSIS: Parse files and detect joins/mappings
  // ==========================================================================

  const analyzeData = async () => {
    if (!targetSchema) {
      setError('Please select a target schema first');
      return;
    }

    setIsAnalyzing(true);
    setError(null);

    try {
      // Step 1: Parse all source files
      const parsedData = new Map<string, any[][]>();
      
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
          parsedData.set(table.id, data);
        }
      }
      setRawData(parsedData);

      // Step 2: Run pipeline engine analysis (without executing merge)
      const engine = new PipelineEngine();
      await engine.loadInputData(sourceTables, parsedData);
      engine.setTargetSchema(targetSchema);

      // Get detected joins (now async)
      const detectedJoins = await engine.planJoins();
      const editableJoins: EditableJoin[] = detectedJoins.map((j, i) => ({
        ...j,
        isEnabled: true,
        isEdited: false
      }));

      // Get detected mappings
      const mappings = await engine.planMappings();
      const report = (engine as any).report as PipelineReport;
      
      const editableMappings: EditableMapping[] = report.mappingDecisions.map((m, i) => ({
        ...m,
        id: `mapping_${i}`,
        isEnabled: true,
        isEdited: false,
        isManual: false
      }));

      // Initialize cleaning rules
      const defaultCleaning: EditableCleaning[] = [
        {
          id: 'clean_nulls',
          column: 'All numeric columns',
          action: 'Fill nulls with 0',
          before: 'null',
          after: '0',
          rowsAffected: 0,
          isEnabled: false
        },
        {
          id: 'clean_trim',
          column: 'All string columns',
          action: 'Trim whitespace',
          before: '" value "',
          after: '"value"',
          rowsAffected: 0,
          isEnabled: true
        },
        {
          id: 'clean_dedup',
          column: 'Primary keys',
          action: 'Remove duplicates',
          before: 'N rows',
          after: 'N unique rows',
          rowsAffected: 0,
          isEnabled: false
        }
      ];

      setConfig({
        ...config,
        joins: editableJoins,
        mappings: editableMappings,
        cleaning: defaultCleaning
      });

      setAnalysisComplete(true);
      setCurrentStep('joins');

    } catch (err: any) {
      setError(err.message || 'Analysis failed');
    } finally {
      setIsAnalyzing(false);
    }
  };

  // ==========================================================================
  // EDITING FUNCTIONS
  // ==========================================================================

  const toggleJoin = (index: number) => {
    const newJoins = [...config.joins];
    newJoins[index].isEnabled = !newJoins[index].isEnabled;
    setConfig({ ...config, joins: newJoins });
  };

  const editJoin = (index: number, updates: Partial<EditableJoin>) => {
    const newJoins = [...config.joins];
    newJoins[index] = { ...newJoins[index], ...updates, isEdited: true };
    setConfig({ ...config, joins: newJoins });
  };

  const addManualJoin = () => {
    if (sourceTables.length < 2) return;
    
    const newJoin: EditableJoin = {
      leftTable: sourceTables[0].id,
      rightTable: sourceTables[1].id,
      leftKey: sourceTables[0].columns[0]?.name || '',
      rightKey: sourceTables[1].columns[0]?.name || '',
      joinType: 'left',
      confidence: 1.0,
      reasoning: 'Manually added by user',
      isEnabled: true,
      isEdited: true
    };
    
    setConfig({ ...config, joins: [...config.joins, newJoin] });
  };

  const removeJoin = (index: number) => {
    const newJoins = config.joins.filter((_, i) => i !== index);
    setConfig({ ...config, joins: newJoins });
  };

  const toggleMapping = (index: number) => {
    const newMappings = [...config.mappings];
    newMappings[index].isEnabled = !newMappings[index].isEnabled;
    setConfig({ ...config, mappings: newMappings });
  };

  const editMapping = (index: number, updates: Partial<EditableMapping>) => {
    const newMappings = [...config.mappings];
    newMappings[index] = { ...newMappings[index], ...updates, isEdited: true };
    setConfig({ ...config, mappings: newMappings });
  };

  const addManualMapping = () => {
    if (!targetSchema || sourceTables.length === 0) return;
    
    const newMapping: EditableMapping = {
      id: `mapping_manual_${Date.now()}`,
      sourceTable: sourceTables[0].name,
      sourceColumn: sourceTables[0].columns[0]?.name || '',
      targetColumn: targetSchema.columns[0]?.name || '',
      confidence: 1.0,
      transformationType: 'direct',
      reasoning: 'Manually added by user',
      isEnabled: true,
      isEdited: true,
      isManual: true
    };
    
    setConfig({ ...config, mappings: [...config.mappings, newMapping] });
  };

  const removeMapping = (index: number) => {
    const newMappings = config.mappings.filter((_, i) => i !== index);
    setConfig({ ...config, mappings: newMappings });
  };

  const toggleCleaning = (index: number) => {
    const newCleaning = [...config.cleaning];
    newCleaning[index].isEnabled = !newCleaning[index].isEnabled;
    setConfig({ ...config, cleaning: newCleaning });
  };

  // ==========================================================================
  // PREVIEW GENERATION
  // ==========================================================================

  const generatePreview = async () => {
    if (!targetSchema) return;

    try {
      // Run pipeline with current configuration
      const engine = new PipelineEngine();
      await engine.loadInputData(sourceTables, rawData);
      engine.setTargetSchema(targetSchema);

      // Apply only enabled joins
      const enabledJoins = config.joins.filter(j => j.isEnabled);
      
      // Convert enabled mappings to Mapping format
      const enabledMappings = config.mappings
        .filter(m => m.isEnabled)
        .map(m => {
          // Find source column ID
          const sourceTable = sourceTables.find(t => t.name === m.sourceTable);
          const sourceCol = sourceTable?.columns.find(c => c.name === m.sourceColumn);
          const targetCol = targetSchema.columns.find(c => c.name === m.targetColumn);
          
          return {
            sourceColumnId: sourceCol?.id || `${m.sourceTable}_${m.sourceColumn}`,
            targetColumnId: targetCol?.id || m.targetColumn,
            confidence: m.confidence,
            transformationType: m.transformationType || 'direct',
            transformation: m.transformation
          };
        });
      
      // Execute with preview limit - ONLY PROCESS SAMPLE for preview
      // This avoids processing 500k+ rows just for preview
      const previewOptions = { 
        ...config.options, 
        previewMode: true,
        previewLimit: 1000  // Only process first 1000 rows for preview
      };
      
      const previewResult = await engine.executeMerge(
        enabledJoins,
        enabledMappings,
        previewOptions
      );

      setPreviewData(previewResult.slice(0, 50));
    } catch (err: any) {
      setError('Preview generation failed: ' + err.message);
    }
  };

  useEffect(() => {
    if (currentStep === 'preview' && rawData.size > 0) {
      generatePreview();
    }
  }, [currentStep]);

  // ==========================================================================
  // EXECUTION
  // ==========================================================================

  const executePipeline = async () => {
    if (!targetSchema) return;

    setIsExecuting(true);
    setError(null);

    try {
      // Check backend health before attempting Spark execution
      console.log('[InteractivePipeline] Checking backend health...');
      const health = await checkBackendHealth();
      console.log('[InteractivePipeline] Backend health:', health);
      
      if (health.status === 'offline') {
        console.error('[InteractivePipeline] ❌ Backend is offline');
        throw new Error('Spark backend is offline. Please start the ingestion API.');
      }
      
      console.log('[InteractivePipeline] ✅ Backend is healthy, proceeding with execution');

      // Build declarative pipeline spec using the same logic as the
      // (now legacy) DeclarativePipelineModal: keep it simple by
      // delegating join/mapping details to the backend spec.

      // For now we reuse the existing preview path on the backend
      // which expects a DeclarativePipelineSpec-like object. We
      // approximate it from the configured mappings.

      const sourceTable = sourceTables[0];
      if (!sourceTable) {
        throw new Error('No source tables available for execution');
      }

      // Helper: strip .csv extension from table names for clean keys
      const getCleanTableName = (name: string) => name.replace(/\.csv$/i, '');
      
      // Simple spec: single-source table with selected mappings
      const spec: any = {
        id: `pipeline_${Date.now()}`,
        name: targetSchema.name,
        version: '1.0',
        sourceTables: sourceTables.map(t => ({
          name: getCleanTableName(t.name),
          id: t.id,
          format: 'csv',
        })),
        targetTable: targetSchema.name,
        targetSchema: targetSchema.id || targetSchema.name,
        transformations: config.mappings
          .filter(m => m.isEnabled)
          .map(m => ({
            sourceTable: getCleanTableName(m.sourceTable),
            sourceColumn: m.sourceColumn,
            targetColumn: m.targetColumn,
            logic: m.transformationType || 'direct',
            expression: m.transformation?.expression || null,
            confidence: m.confidence || 1.0,
          })),
        joins: config.joins
          .filter(j => j.isEnabled)
          .map(j => ({
            leftTable: getCleanTableName(j.leftTable),
            rightTable: getCleanTableName(j.rightTable),
            leftKey: j.leftKey,
            rightKey: j.rightKey,
            joinType: j.joinType,
            confidence: j.confidence,
            on: j.leftKey && j.rightKey ? [{ leftColumn: j.leftKey, rightColumn: j.rightKey }] : []
          })),
        lineage: {
          sourceFiles: sourceTables.map(t => t.name),
        },
      };

      // Build input_paths from sourceTables
      // Keys should match the clean table names in spec.sourceTables
      // Values point to files accessible by Spark workers at /opt/spark/work-dir/data/
      const input_paths: Record<string, string> = {};
      sourceTables.forEach(table => {
        const fileName = (table as any).file?.name || table.name;
        const cleanKey = getCleanTableName(table.name);
        input_paths[cleanKey] = `/opt/spark/work-dir/data/${fileName}`;
      });

      const backendUrl = (import.meta as any).env?.VITE_INGESTION_API || 'http://localhost:8000';
      const response = await fetch(`${backendUrl}/api/pipeline/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spec,
          input_paths,
          execute_mode: 'preview',
          preview_limit: 1000,
        }),
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Spark execution failed: ${response.status} ${response.statusText}${text ? ' - ' + text : ''}`);
      }

      const sparkResult = await response.json();
      
      console.log('[InteractivePipeline] Backend response:', {
        hasLineage: !!sparkResult.lineage,
        executionEngine: sparkResult.lineage?.executionEngine
      });

      // Construct a PipelineResult-like object for the UI
      const columns = sparkResult.columns || (targetSchema.columns || []).map(c => c.name);
      const data = sparkResult.data || [];

      // Calculate quality metrics from the actual data
      const engine = new PipelineEngine();
      const calculatedMetrics = await engine.calculateQualityMetrics(data, targetSchema);
      
      console.log('[InteractivePipeline] Calculated quality metrics:', calculatedMetrics);

      const report: PipelineReport = {
        summary: {
          inputRows: sparkResult.input_row_count || sparkResult.row_count || data.length,
          outputRows: sparkResult.row_count || data.length,
          executionTimeMs: sparkResult.execution_time_ms || 0,
          overallConfidence: calculatedMetrics.overallConfidence || 0.85,
        },
        joinPlan: config.joins.filter(j => j.isEnabled),
        mappingDecisions: config.mappings.filter(m => m.isEnabled),
        cleaningActions: [],
        unmappedSourceColumns: [],
        unmappedTargetColumns: [],
        qualityMetrics: {
          completeness: calculatedMetrics.completeness,
          validity: calculatedMetrics.validity,
          duplicateRate: calculatedMetrics.duplicateRate || 0,
          nullsRemaining: calculatedMetrics.nullsRemaining,
          duplicates: calculatedMetrics.duplicates || 0,
        },
        warnings: sparkResult.warnings || [],
        errors: sparkResult.errors || [],
      } as any;

      const pipelineResult: PipelineResult = {
        success: sparkResult.success !== false,
        data,
        columns,
        report,
        lineage: sparkResult.lineage,
        pySparkCode: sparkResult.pyspark_code || '',
        sparkJob: {
          submitCommand: sparkResult.submit_command || '',
          driverPod: sparkResult.driver_pod || '',
          applicationId: sparkResult.application_id || '',
          status: sparkResult.status || 'completed',
        } as any,
      } as any;

      setResult(pipelineResult);

    } catch (err: any) {
      setError('PySpark generation failed: ' + err.message);
    } finally {
      setIsExecuting(false);
    }
  };

  // ==========================================================================
  // SAVE/LOAD CONFIGURATION
  // ==========================================================================

  const saveConfiguration = () => {
    const configJson = JSON.stringify({
      version: '1.0',
      timestamp: new Date().toISOString(),
      targetSchema: targetSchema?.name,
      config
    }, null, 2);

    const blob = new Blob([configJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `pipeline_config_${new Date().toISOString().split('T')[0]}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const loadConfiguration = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const loaded = JSON.parse(e.target?.result as string);
        if (loaded.config) {
          setConfig(loaded.config);
          setAnalysisComplete(true);
        }
      } catch (err) {
        setError('Failed to load configuration file');
      }
    };
    reader.readAsText(file);
  };

  // ==========================================================================
  // RENDER
  // ==========================================================================

  return (
    <div className="fixed inset-0 bg-black/90 flex items-center justify-center z-50 p-4">
      <div className="bg-gray-800 rounded-xl w-full max-w-7xl h-[95vh] flex flex-col overflow-hidden">
        
        {/* Header */}
        <div className="bg-gray-900 p-4 border-b border-gray-700 flex justify-between items-center">
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              ⚡ Interactive Pipeline Editor
            </h2>
            <p className="text-sm text-gray-400">
              Review, modify, and execute your data pipeline step by step
            </p>
          </div>
          <div className="flex items-center gap-3">
            {analysisComplete && (
              <>
                <button
                  onClick={saveConfiguration}
                  className="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 rounded text-white text-sm"
                >
                  💾 Save Config
                </button>
                <label className="px-3 py-1.5 bg-gray-600 hover:bg-gray-500 rounded text-white text-sm cursor-pointer">
                  📂 Load Config
                  <input
                    type="file"
                    accept=".json"
                    onChange={loadConfiguration}
                    className="hidden"
                  />
                </label>
              </>
            )}
            <button onClick={onClose} className="text-gray-400 hover:text-white text-2xl ml-4">
              &times;
            </button>
          </div>
        </div>

        {/* Step Navigation */}
        <div className="bg-gray-850 border-b border-gray-700 px-4 py-3">
          <div className="flex items-center gap-2">
            {steps.map((step, index) => (
              <React.Fragment key={step.id}>
                <button
                  onClick={() => analysisComplete && setCurrentStep(step.id)}
                  disabled={!analysisComplete && step.id !== 'overview'}
                  className={`
                    flex items-center gap-2 px-4 py-2 rounded-lg transition-all
                    ${currentStep === step.id 
                      ? 'bg-blue-600 text-white' 
                      : analysisComplete 
                        ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' 
                        : 'bg-gray-800 text-gray-500 cursor-not-allowed'}
                  `}
                >
                  <span>{step.icon}</span>
                  <span className="text-sm font-medium">{step.label}</span>
                </button>
                {index < steps.length - 1 && (
                  <span className="text-gray-600">→</span>
                )}
              </React.Fragment>
            ))}
          </div>
        </div>

        {/* Main Content */}
        <div className="flex-1 overflow-auto p-6">
          {error && (
            <div className="mb-4 p-4 bg-red-900/30 border border-red-500 rounded-lg text-red-300">
              ❌ {error}
            </div>
          )}

          {/* Overview Step */}
          {currentStep === 'overview' && (
            <OverviewStep
              sourceTables={sourceTables}
              targetSchema={targetSchema}
              isAnalyzing={isAnalyzing}
              analysisComplete={analysisComplete}
              onAnalyze={analyzeData}
            />
          )}

          {/* Joins Step */}
          {currentStep === 'joins' && (
            <JoinsStep
              joins={config.joins}
              sourceTables={sourceTables}
              onToggle={toggleJoin}
              onEdit={editJoin}
              onAdd={addManualJoin}
              onRemove={removeJoin}
            />
          )}

          {/* Mappings Step */}
          {currentStep === 'mappings' && (
            <MappingsStep
              mappings={config.mappings}
              sourceTables={sourceTables}
              targetSchema={targetSchema}
              onToggle={toggleMapping}
              onEdit={editMapping}
              onAdd={addManualMapping}
              onRemove={removeMapping}
            />
          )}

          {/* Cleaning Step */}
          {currentStep === 'cleaning' && (
            <CleaningStep
              cleaning={config.cleaning}
              options={config.options}
              onToggle={toggleCleaning}
              onOptionsChange={(opts) => setConfig({ ...config, options: opts })}
            />
          )}

          {/* Preview Step */}
          {currentStep === 'preview' && (
            <PreviewStep
              data={previewData}
              targetSchema={targetSchema}
              config={config}
            />
          )}

          {/* Execute Step */}
          {currentStep === 'execute' && (
            <ExecuteStep
              config={config}
              result={result}
              isExecuting={isExecuting}
              onExecute={executePipeline}
            />
          )}
        </div>

        {/* Footer Navigation */}
        <div className="bg-gray-900 border-t border-gray-700 p-4 flex justify-between">
          <button
            onClick={() => {
              const idx = steps.findIndex(s => s.id === currentStep);
              if (idx > 0) setCurrentStep(steps[idx - 1].id);
            }}
            disabled={currentStep === 'overview'}
            className="px-6 py-2 bg-gray-700 hover:bg-gray-600 disabled:bg-gray-800 disabled:text-gray-500 rounded-lg text-white"
          >
            ← Previous
          </button>
          
          <div className="flex gap-3">
            {currentStep !== 'execute' && analysisComplete && (
              <button
                onClick={() => {
                  const idx = steps.findIndex(s => s.id === currentStep);
                  if (idx < steps.length - 1) setCurrentStep(steps[idx + 1].id);
                }}
                className="px-6 py-2 bg-blue-600 hover:bg-blue-500 rounded-lg text-white"
              >
                Next →
              </button>
            )}
            {currentStep === 'execute' && !result && (
              <button
                onClick={executePipeline}
                disabled={isExecuting}
                className="px-8 py-2 bg-green-600 hover:bg-green-500 disabled:bg-gray-600 rounded-lg text-white font-bold"
              >
                {isExecuting ? '⏳ Running...' : '🚀 Execute Pipeline'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// SUB-COMPONENTS: Step Panels
// ============================================================================

const OverviewStep: React.FC<{
  sourceTables: TableDef[];
  targetSchema: TableDef | null;
  isAnalyzing: boolean;
  analysisComplete: boolean;
  onAnalyze: () => void;
}> = ({ sourceTables, targetSchema, isAnalyzing, analysisComplete, onAnalyze }) => (
  <div className="space-y-6">
    <div className="grid grid-cols-2 gap-6">
      {/* Source Tables */}
      <div className="bg-gray-700/50 rounded-lg p-5">
        <h3 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
          📥 Source Tables ({sourceTables.length})
        </h3>
        <div className="space-y-3">
          {sourceTables.map(table => (
            <div key={table.id} className="bg-gray-800 rounded-lg p-4">
              <div className="flex items-center justify-between">
                <span className="text-cyan-400 font-mono">{table.name}</span>
                <span className="text-gray-400 text-sm">{table.columns.length} columns</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1">
                {table.columns.slice(0, 5).map(col => (
                  <span key={col.id} className="px-2 py-0.5 bg-gray-700 rounded text-xs text-gray-300">
                    {col.name}
                  </span>
                ))}
                {table.columns.length > 5 && (
                  <span className="text-gray-500 text-xs">+{table.columns.length - 5} more</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Target Schema */}
      <div className="bg-gray-700/50 rounded-lg p-5">
        <h3 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
          🎯 Target Schema
        </h3>
        {targetSchema ? (
          <div className="bg-gray-800 rounded-lg p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-green-400 font-mono text-lg">{targetSchema.name}</span>
              <span className="text-gray-400 text-sm">{targetSchema.columns.length} columns</span>
            </div>
            <div className="max-h-64 overflow-auto space-y-1">
              {targetSchema.columns.map(col => (
                <div key={col.id} className="flex items-center gap-2 text-sm">
                  <span className="text-gray-300">{col.name}</span>
                  <span className="text-gray-500 text-xs">({col.type})</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="text-center py-10 text-gray-400">
            No target schema selected
          </div>
        )}
      </div>
    </div>

    {/* Analyze Button */}
    <div className="text-center py-6">
      {!analysisComplete ? (
        <button
          onClick={onAnalyze}
          disabled={isAnalyzing || !targetSchema || sourceTables.length === 0}
          className="px-8 py-4 bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 disabled:from-gray-600 disabled:to-gray-600 rounded-xl text-white font-bold text-lg transition-all"
        >
          {isAnalyzing ? (
            <span className="flex items-center gap-3">
              <span className="animate-spin">⚙️</span> Analyzing data...
            </span>
          ) : (
            <span className="flex items-center gap-3">
              🔍 Analyze & Detect Pipeline
            </span>
          )}
        </button>
      ) : (
        <div className="text-green-400 flex items-center justify-center gap-2">
          ✅ Analysis complete! Navigate through steps to review and edit.
        </div>
      )}
    </div>
  </div>
);

const JoinsStep: React.FC<{
  joins: EditableJoin[];
  sourceTables: TableDef[];
  onToggle: (index: number) => void;
  onEdit: (index: number, updates: Partial<EditableJoin>) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
}> = ({ joins, sourceTables, onToggle, onEdit, onAdd, onRemove }) => {
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h3 className="text-lg font-semibold text-white">
          🔗 Join Keys ({joins.filter(j => j.isEnabled).length} enabled)
        </h3>
        <button
          onClick={onAdd}
          className="px-4 py-2 bg-green-600 hover:bg-green-500 rounded-lg text-white text-sm"
        >
          + Add Manual Join
        </button>
      </div>

      <p className="text-gray-400 text-sm">
        Join keys detected using <strong className="text-cyan-400">multi-method weighted voting</strong>: 
        PATTERN (domain keywords), ALIAS (schema registry), CONTENT (value overlap), 
        STATISTICS (distribution), CARDINALITY (FK detection), SEMANTIC (name inference).
      </p>

      {joins.length === 0 ? (
        <div className="text-center py-10 bg-gray-700/30 rounded-lg text-gray-400">
          No joins detected. Add manual joins or proceed without joining.
        </div>
      ) : (
        <div className="space-y-3">
          {joins.map((join, index) => (
            <div
              key={index}
              className={`
                bg-gray-700/50 rounded-lg p-4 border-2 transition-all
                ${join.isEnabled ? 'border-green-500/50' : 'border-gray-600 opacity-60'}
                ${join.isEdited ? 'ring-2 ring-yellow-500/50' : ''}
              `}
            >
              {editingIndex === index ? (
                // Edit Mode
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-sm text-gray-400">Left Table</label>
                      <select
                        value={join.leftTable}
                        onChange={(e) => onEdit(index, { leftTable: e.target.value })}
                        className="w-full mt-1 bg-gray-600 border border-gray-500 rounded px-3 py-2 text-white"
                      >
                        {sourceTables.map(t => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-sm text-gray-400">Left Key</label>
                      <select
                        value={join.leftKey}
                        onChange={(e) => onEdit(index, { leftKey: e.target.value })}
                        className="w-full mt-1 bg-gray-600 border border-gray-500 rounded px-3 py-2 text-white"
                      >
                        {sourceTables.find(t => t.id === join.leftTable)?.columns.map(c => (
                          <option key={c.id} value={c.name}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-sm text-gray-400">Right Table</label>
                      <select
                        value={join.rightTable}
                        onChange={(e) => onEdit(index, { rightTable: e.target.value })}
                        className="w-full mt-1 bg-gray-600 border border-gray-500 rounded px-3 py-2 text-white"
                      >
                        {sourceTables.map(t => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-sm text-gray-400">Right Key</label>
                      <select
                        value={join.rightKey}
                        onChange={(e) => onEdit(index, { rightKey: e.target.value })}
                        className="w-full mt-1 bg-gray-600 border border-gray-500 rounded px-3 py-2 text-white"
                      >
                        {sourceTables.find(t => t.id === join.rightTable)?.columns.map(c => (
                          <option key={c.id} value={c.name}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="text-sm text-gray-400">Join Type</label>
                    <select
                      value={join.joinType}
                      onChange={(e) => onEdit(index, { joinType: e.target.value as 'left' | 'inner' | 'outer' })}
                      className="mt-1 bg-gray-600 border border-gray-500 rounded px-3 py-2 text-white"
                    >
                      <option value="left">LEFT JOIN</option>
                      <option value="inner">INNER JOIN</option>
                      <option value="outer">OUTER JOIN</option>
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setEditingIndex(null)}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded text-white text-sm"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                // View Mode
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={join.isEnabled}
                      onChange={() => onToggle(index)}
                      className="w-5 h-5 rounded"
                    />
                    <div>
                      <div className="flex items-center gap-2 text-sm">
                        <span className="text-cyan-400 font-mono">{join.leftTable}</span>
                        <span className="text-gray-500">.{join.leftKey}</span>
                        <span className="text-gray-400 px-2">↔</span>
                        <span className="text-cyan-400 font-mono">{join.rightTable}</span>
                        <span className="text-gray-500">.{join.rightKey}</span>
                        <span className="px-2 py-0.5 bg-gray-600 rounded text-xs text-gray-300 ml-2">
                          {join.joinType.toUpperCase()}
                        </span>
                      </div>
                      {/* Show voting method badges if present in reasoning */}
                      <div className="flex flex-wrap items-center gap-1 mt-1">
                        {join.reasoning.includes('Voting') && (
                          <>
                            {join.reasoning.includes('PATTERN') && (
                              <span className="px-1.5 py-0.5 bg-blue-900/50 text-blue-300 rounded text-[10px]">PATTERN</span>
                            )}
                            {join.reasoning.includes('ALIAS') && (
                              <span className="px-1.5 py-0.5 bg-purple-900/50 text-purple-300 rounded text-[10px]">ALIAS</span>
                            )}
                            {join.reasoning.includes('CONTENT') && (
                              <span className="px-1.5 py-0.5 bg-pink-900/50 text-pink-300 rounded text-[10px]">CONTENT</span>
                            )}
                            {join.reasoning.includes('STATISTICS') && (
                              <span className="px-1.5 py-0.5 bg-emerald-900/50 text-emerald-300 rounded text-[10px]">STATS</span>
                            )}
                            {join.reasoning.includes('CARDINALITY') && (
                              <span className="px-1.5 py-0.5 bg-amber-900/50 text-amber-300 rounded text-[10px]">CARD</span>
                            )}
                            {join.reasoning.includes('LLM') && (
                              <span className="px-1.5 py-0.5 bg-violet-900/50 text-violet-300 rounded text-[10px]">SEMANTIC</span>
                            )}
                          </>
                        )}
                        {join.reasoning.includes('Knowledge Map') && (
                          <span className="px-1.5 py-0.5 bg-cyan-900/50 text-cyan-300 rounded text-[10px]">KNOWLEDGE MAP</span>
                        )}
                      </div>
                      <p className="text-xs text-gray-400 mt-1 max-w-md truncate" title={join.reasoning}>{join.reasoning}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`
                      px-3 py-1 rounded text-sm
                      ${join.confidence > 0.7 ? 'bg-green-900/50 text-green-300' :
                        join.confidence > 0.4 ? 'bg-yellow-900/50 text-yellow-300' :
                        'bg-red-900/50 text-red-300'}
                    `}>
                      {Math.round(join.confidence * 100)}%
                    </span>
                    {join.isEdited && (
                      <span className="text-yellow-400 text-xs">Modified</span>
                    )}
                    <button
                      onClick={() => setEditingIndex(index)}
                      className="px-3 py-1 bg-gray-600 hover:bg-gray-500 rounded text-white text-sm"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => onRemove(index)}
                      className="px-3 py-1 bg-red-600/50 hover:bg-red-500 rounded text-white text-sm"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const MappingsStep: React.FC<{
  mappings: EditableMapping[];
  sourceTables: TableDef[];
  targetSchema: TableDef | null;
  onToggle: (index: number) => void;
  onEdit: (index: number, updates: Partial<EditableMapping>) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
}> = ({ mappings, sourceTables, targetSchema, onToggle, onEdit, onAdd, onRemove }) => {
  const [filter, setFilter] = useState<'all' | 'high' | 'low' | 'disabled'>('all');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  const filteredMappings = mappings.filter(m => {
    if (filter === 'high') return m.confidence > 0.7 && m.isEnabled;
    if (filter === 'low') return m.confidence <= 0.7 && m.isEnabled;
    if (filter === 'disabled') return !m.isEnabled;
    return true;
  });

  const allSourceColumns = sourceTables.flatMap(t => t.columns.map(c => ({ ...c, tableName: t.name })));

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h3 className="text-lg font-semibold text-white">
          📍 Column Mappings ({mappings.filter(m => m.isEnabled).length} enabled)
        </h3>
        <div className="flex gap-2">
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as any)}
            className="bg-gray-700 border border-gray-600 rounded px-3 py-2 text-white text-sm"
          >
            <option value="all">All ({mappings.length})</option>
            <option value="high">High Confidence ({mappings.filter(m => m.confidence > 0.7).length})</option>
            <option value="low">Low Confidence ({mappings.filter(m => m.confidence <= 0.7).length})</option>
            <option value="disabled">Disabled ({mappings.filter(m => !m.isEnabled).length})</option>
          </select>
          <button
            onClick={onAdd}
            className="px-4 py-2 bg-green-600 hover:bg-green-500 rounded-lg text-white text-sm"
          >
            + Add Mapping
          </button>
        </div>
      </div>

      <div className="max-h-[500px] overflow-auto space-y-2">
        {filteredMappings.map((mapping, index) => {
          const realIndex = mappings.indexOf(mapping);
          
          return (
            <div
              key={mapping.id}
              className={`
                bg-gray-700/50 rounded-lg p-3 border transition-all
                ${mapping.isEnabled ? 'border-green-500/30' : 'border-gray-600 opacity-60'}
                ${mapping.isEdited ? 'ring-1 ring-yellow-500/50' : ''}
              `}
            >
              {editingIndex === realIndex ? (
                // Edit Mode
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-4">
                    <div>
                      <label className="text-sm text-gray-400">Source Column</label>
                      <select
                        value={`${mapping.sourceTable}.${mapping.sourceColumn}`}
                        onChange={(e) => {
                          const [table, col] = e.target.value.split('.');
                          onEdit(realIndex, { sourceTable: table, sourceColumn: col });
                        }}
                        className="w-full mt-1 bg-gray-600 border border-gray-500 rounded px-3 py-2 text-white text-sm"
                      >
                        {allSourceColumns.map(c => (
                          <option key={`${c.tableName}.${c.name}`} value={`${c.tableName}.${c.name}`}>
                            {c.tableName}.{c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-sm text-gray-400">Target Column</label>
                      <select
                        value={mapping.targetColumn}
                        onChange={(e) => onEdit(realIndex, { targetColumn: e.target.value })}
                        className="w-full mt-1 bg-gray-600 border border-gray-500 rounded px-3 py-2 text-white text-sm"
                      >
                        {targetSchema?.columns.map(c => (
                          <option key={c.id} value={c.name}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-sm text-gray-400">Transformation</label>
                      <select
                        value={mapping.transformationType}
                        onChange={(e) => onEdit(realIndex, { transformationType: e.target.value })}
                        className="w-full mt-1 bg-gray-600 border border-gray-500 rounded px-3 py-2 text-white text-sm"
                      >
                        <option value="direct">Direct</option>
                        <option value="unit_conversion">Unit Conversion</option>
                        <option value="custom">Custom</option>
                      </select>
                    </div>
                  </div>
                  <button
                    onClick={() => setEditingIndex(null)}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded text-white text-sm"
                  >
                    Done
                  </button>
                </div>
              ) : (
                // View Mode
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={mapping.isEnabled}
                      onChange={() => onToggle(realIndex)}
                      className="w-4 h-4 rounded"
                    />
                    <div className="flex items-center gap-2 text-sm">
                      <span className="text-gray-500">{mapping.sourceTable}.</span>
                      <span className="text-blue-400 font-mono">{mapping.sourceColumn}</span>
                      <span className="text-gray-500">→</span>
                      <span className="text-green-400 font-mono">{mapping.targetColumn}</span>
                      {mapping.transformationType !== 'direct' && (
                        <span className="px-2 py-0.5 bg-purple-900/50 rounded text-xs text-purple-300">
                          {mapping.transformationType}
                        </span>
                      )}
                      {mapping.isManual && (
                        <span className="px-2 py-0.5 bg-yellow-900/50 rounded text-xs text-yellow-300">
                          Manual
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`
                      px-2 py-0.5 rounded text-xs
                      ${mapping.confidence > 0.8 ? 'bg-green-900/50 text-green-300' :
                        mapping.confidence > 0.5 ? 'bg-yellow-900/50 text-yellow-300' :
                        'bg-orange-900/50 text-orange-300'}
                    `}>
                      {Math.round(mapping.confidence * 100)}%
                    </span>
                    <button
                      onClick={() => setEditingIndex(realIndex)}
                      className="px-2 py-1 bg-gray-600 hover:bg-gray-500 rounded text-white text-xs"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => onRemove(realIndex)}
                      className="px-2 py-1 bg-red-600/50 hover:bg-red-500 rounded text-white text-xs"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

const CleaningStep: React.FC<{
  cleaning: EditableCleaning[];
  options: PipelineOptions;
  onToggle: (index: number) => void;
  onOptionsChange: (options: PipelineOptions) => void;
}> = ({ cleaning, options, onToggle, onOptionsChange }) => (
  <div className="space-y-6">
    <h3 className="text-lg font-semibold text-white">🧹 Data Cleaning Rules</h3>
    
    {/* Cleaning Rules */}
    <div className="space-y-3">
      {cleaning.map((rule, index) => (
        <div
          key={rule.id}
          className={`
            bg-gray-700/50 rounded-lg p-4 border-2 transition-all
            ${rule.isEnabled ? 'border-green-500/50' : 'border-gray-600 opacity-60'}
          `}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                checked={rule.isEnabled}
                onChange={() => onToggle(index)}
                className="w-5 h-5 rounded"
              />
              <div>
                <p className="text-white font-medium">{rule.action}</p>
                <p className="text-sm text-gray-400">
                  Applied to: {rule.column}
                </p>
              </div>
            </div>
            <div className="text-sm text-gray-400">
              <span className="text-red-400">{rule.before}</span>
              <span className="mx-2">→</span>
              <span className="text-green-400">{rule.after}</span>
            </div>
          </div>
        </div>
      ))}
    </div>

    {/* Additional Options */}
    <div className="bg-gray-700/50 rounded-lg p-5">
      <h4 className="text-white font-medium mb-4">Additional Options</h4>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="text-sm text-gray-400">Null Handling</label>
          <select
            value={options.fillNulls}
            onChange={(e) => onOptionsChange({ ...options, fillNulls: e.target.value as any })}
            className="w-full mt-1 bg-gray-600 border border-gray-500 rounded px-3 py-2 text-white"
          >
            <option value="none">Keep Nulls</option>
            <option value="zero">Replace with 0</option>
            <option value="mean">Replace with Mean</option>
            <option value="forward">Forward Fill</option>
          </select>
        </div>
        <div>
          <label className="text-sm text-gray-400">Date Format</label>
          <select
            value={options.dateFormat}
            onChange={(e) => onOptionsChange({ ...options, dateFormat: e.target.value })}
            className="w-full mt-1 bg-gray-600 border border-gray-500 rounded px-3 py-2 text-white"
          >
            <option value="YYYY-MM-DD">YYYY-MM-DD</option>
            <option value="DD-MM-YYYY">DD-MM-YYYY</option>
            <option value="MM/DD/YYYY">MM/DD/YYYY</option>
            <option value="ISO">ISO 8601</option>
          </select>
        </div>
      </div>
    </div>
  </div>
);

const PreviewStep: React.FC<{
  data: Record<string, any>[];
  targetSchema: TableDef | null;
  config: PipelineConfiguration;
}> = ({ data, targetSchema, config }) => (
  <div className="space-y-4">
    <div className="flex justify-between items-center">
      <h3 className="text-lg font-semibold text-white">👁️ Data Preview</h3>
      <div className="text-sm text-gray-400">
        Showing {data.length} rows | {config.joins.filter(j => j.isEnabled).length} joins | {config.mappings.filter(m => m.isEnabled).length} mappings
      </div>
    </div>

    {data.length === 0 ? (
      <div className="text-center py-20 bg-gray-700/30 rounded-lg text-gray-400">
        No preview data available. Make sure you have source data and at least some mappings enabled.
      </div>
    ) : (
      <div className="overflow-auto max-h-[500px] border border-gray-600 rounded-lg">
        <table className="w-full text-sm">
          <thead className="bg-gray-800 sticky top-0">
            <tr>
              {Object.keys(data[0] || {}).slice(0, 12).map(col => (
                <th key={col} className="px-3 py-2 text-left text-gray-300 font-mono text-xs whitespace-nowrap border-b border-gray-700">
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((row, i) => (
              <tr key={i} className="border-t border-gray-700/50 hover:bg-gray-700/30">
                {Object.keys(row).slice(0, 12).map(col => (
                  <td key={col} className="px-3 py-2 text-gray-200 font-mono text-xs whitespace-nowrap">
                    {row[col] === null || row[col] === undefined ? (
                      <span className="text-gray-500 italic">null</span>
                    ) : (
                      String(row[col]).substring(0, 25)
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

const ExecuteStep: React.FC<{
  config: PipelineConfiguration;
  result: PipelineResult | null;
  isExecuting: boolean;
  onExecute: () => void;
}> = ({ config, result, isExecuting, onExecute }) => {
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

  return (
    <div className="space-y-6">
      {!result ? (
        // Pre-execution summary
        <div className="space-y-4">
          <h3 className="text-lg font-semibold text-white">🚀 Ready to Execute</h3>
          
          <div className="bg-gray-700/50 rounded-lg p-5">
            <h4 className="text-white font-medium mb-3">Pipeline Summary</h4>
            <div className="grid grid-cols-3 gap-4 text-center">
              <div className="bg-gray-800 rounded p-4">
                <p className="text-3xl font-bold text-blue-400">{config.joins.filter(j => j.isEnabled).length}</p>
                <p className="text-sm text-gray-400">Joins</p>
              </div>
              <div className="bg-gray-800 rounded p-4">
                <p className="text-3xl font-bold text-green-400">{config.mappings.filter(m => m.isEnabled).length}</p>
                <p className="text-sm text-gray-400">Mappings</p>
              </div>
              <div className="bg-gray-800 rounded p-4">
                <p className="text-3xl font-bold text-purple-400">{config.cleaning.filter(c => c.isEnabled).length}</p>
                <p className="text-sm text-gray-400">Cleaning Rules</p>
              </div>
            </div>
          </div>

          <div className="text-center py-6">
            <button
              onClick={onExecute}
              disabled={isExecuting}
              className="px-12 py-4 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-500 hover:to-emerald-500 disabled:from-gray-600 disabled:to-gray-600 rounded-xl text-white font-bold text-lg transition-all"
            >
              {isExecuting ? (
                <span className="flex items-center gap-3">
                  <span className="animate-spin">⚙️</span> Executing Pipeline...
                </span>
              ) : (
                <span className="flex items-center gap-3">
                  🚀 Execute Pipeline
                </span>
              )}
            </button>
          </div>
        </div>
      ) : (
        // Post-execution results
        <div className="space-y-4">
          <div className={`rounded-lg p-6 ${result.success ? 'bg-green-900/30 border border-green-500' : 'bg-red-900/30 border border-red-500'}`}>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-2xl font-bold text-white flex items-center gap-3">
                  {result.success ? '✅ Pipeline Completed Successfully' : '❌ Pipeline Failed'}
                </h3>
                <p className="text-gray-300 mt-1">
                  {result.report.summary.outputRows.toLocaleString()} rows generated in {result.report.summary.executionTimeMs}ms
                </p>
                <p className="text-blue-400 text-sm mt-1 flex items-center gap-2">
                  <Zap size={14} />
                  Engine: {(result as any).lineage?.executionEngine || 'Browser (Local)'}
                </p>
              </div>
              <div className="text-right">
                <p className="text-4xl font-bold text-white">
                  {Math.round(result.report.summary.overallConfidence * 100)}%
                </p>
                <p className="text-sm text-gray-400">Confidence</p>
              </div>
            </div>
          </div>

          {/* Quality Metrics */}
          <div className="grid grid-cols-4 gap-4">
            <div className="bg-gray-700/50 rounded-lg p-4 text-center">
              <p className="text-2xl font-bold text-blue-400">
                {Math.round(result.report.qualityMetrics.completeness * 100)}%
              </p>
              <p className="text-sm text-gray-400">Completeness</p>
            </div>
            <div className="bg-gray-700/50 rounded-lg p-4 text-center">
              <p className="text-2xl font-bold text-green-400">
                {Math.round(result.report.qualityMetrics.validity * 100)}%
              </p>
              <p className="text-sm text-gray-400">Validity</p>
            </div>
            <div className="bg-gray-700/50 rounded-lg p-4 text-center">
              <p className="text-2xl font-bold text-yellow-400">
                {result.report.qualityMetrics.duplicates}
              </p>
              <p className="text-sm text-gray-400">Duplicates</p>
            </div>
            <div className="bg-gray-700/50 rounded-lg p-4 text-center">
              <p className="text-2xl font-bold text-orange-400">
                {result.report.qualityMetrics.nullsRemaining}
              </p>
              <p className="text-sm text-gray-400">Nulls</p>
            </div>
          </div>

          {/* Download Buttons */}
          <div className="flex justify-center gap-4 py-4">
            <button
              onClick={downloadCSV}
              className="px-6 py-3 bg-blue-600 hover:bg-blue-500 rounded-lg text-white font-medium"
            >
              ⬇️ Download CSV
            </button>
            <button
              onClick={() => {
                const json = JSON.stringify(result.report, null, 2);
                const blob = new Blob([json], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = `pipeline_report_${new Date().toISOString().split('T')[0]}.json`;
                link.click();
                URL.revokeObjectURL(url);
              }}
              className="px-6 py-3 bg-purple-600 hover:bg-purple-500 rounded-lg text-white font-medium"
            >
              📄 Download Report
            </button>
          </div>

          {/* Warnings & Errors */}
          {result.report.warnings.length > 0 && (
            <div className="bg-yellow-900/20 border border-yellow-700 rounded-lg p-4">
              <p className="text-yellow-400 font-semibold mb-2">⚠️ Warnings</p>
              <ul className="space-y-1">
                {result.report.warnings.map((w, i) => (
                  <li key={i} className="text-sm text-yellow-200">• {w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default InteractivePipelineEditor;
