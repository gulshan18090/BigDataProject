/**
 * Enterprise Schema Selector Component
 * 
 * Advanced UI for multi-signal schema matching with:
 * - Multiple analysis methods (Statistical, Semantic, Structural, Pattern, Knowledge Graph, Correlation)
 * - Configurable method weights
 * - Detailed analysis breakdown
 * - Knowledge map visualization
 * - Column-level match explanations
 * - Correlation dependency analysis
 */

import React, { useState, useMemo, useEffect } from 'react';
import { TableDef, ColumnDef, DataType } from '../types';
import { schemaRegistry, SchemaDefinition } from '../services/schemaRegistry';
import { autoMapper } from '../services/autoMapper';
import { metadataService, TableMetadata, generateMetadata } from '../services/metadataService';
import { 
  enterpriseSchemaAnalyzer, 
  SchemaAnalysisResult, 
  AnalysisMethod,
  InputKnowledgeMap,
  ColumnMatchDetail,
  CorrelationDependencyResult
} from '../services/enterpriseSchemaAnalyzer';
import { 
  Database, CheckCircle, XCircle, Zap, ChevronDown, ChevronRight, 
  Info, Sparkles, BarChart3, Brain, GitBranch, Regex, Network,
  Settings, AlertTriangle, CheckCircle2, Circle, ArrowRight,
  Target, Layers, PieChart, Activity, Eye, EyeOff, TrendingUp, Link2
} from 'lucide-react';

interface EnterpriseSchemaSelectProps {
  sourceTables: TableDef[];
  sourceData: Record<string, any[][]>; // tableId -> rows
  onSchemaSelect: (schemaId: string, targetTable: TableDef) => void;
  onAutoMap: (mappings: any[]) => void;
}

type AnalysisTab = 'overview' | 'methods' | 'columns' | 'correlations' | 'quality';

export const EnterpriseSchemaSelector: React.FC<EnterpriseSchemaSelectProps> = ({
  sourceTables,
  sourceData,
  onSchemaSelect,
  onAutoMap
}) => {
  const [selectedSchemaId, setSelectedSchemaId] = useState<string | null>(null);
  const [expandedSchema, setExpandedSchema] = useState<string | null>(null);
  const [isAutoMapping, setIsAutoMapping] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [activeTab, setActiveTab] = useState<AnalysisTab>('overview');
  const [showMethodConfig, setShowMethodConfig] = useState(false);
  const [analysisResults, setAnalysisResults] = useState<SchemaAnalysisResult[]>([]);
  const [inputKnowledgeMap, setInputKnowledgeMap] = useState<InputKnowledgeMap | null>(null);
  
  // Sample output files for correlation analysis
  const [sampleOutputFiles, setSampleOutputFiles] = useState<Record<string, { 
    fileName: string; 
    headers: string[]; 
    data: any[][]; 
    correlations: { col1: string; col2: string; correlation: number }[] 
  }>>({});
  
  const [methodWeights, setMethodWeights] = useState<Record<string, number>>({
    Statistical: 0.15,
    Semantic: 0.20,
    Structural: 0.15,
    Pattern: 0.10,
    KnowledgeGraph: 0.15,
    CorrelationDependency: 0.25
  });

  // Generate metadata for source tables
  const sourceMetadata: TableMetadata[] = useMemo(() => {
    return sourceTables.map(table => {
      const rows = sourceData[table.id] || [];
      const headers = table.columns.map(c => c.name);
      return generateMetadata(table.id, table.name, table.name, headers, rows);
    });
  }, [sourceTables, sourceData]);

  // Run analysis when metadata is ready
  useEffect(() => {
    if (sourceMetadata.length > 0) {
      setIsAnalyzing(true);
      
      // Use setTimeout to not block UI
      setTimeout(() => {
        const results = enterpriseSchemaAnalyzer.analyzeAll(sourceTables, sourceMetadata);
        setAnalysisResults(results);
        
        const knowledgeMap = enterpriseSchemaAnalyzer.buildInputKnowledgeMap(sourceMetadata);
        setInputKnowledgeMap(knowledgeMap);
        
        setIsAnalyzing(false);
      }, 100);
    }
  }, [sourceMetadata, sourceTables]);

  const handleSelectSchema = (schemaId: string) => {
    setSelectedSchemaId(schemaId);
    const targetTable = schemaRegistry.schemaToTableDef(schemaId);
    if (targetTable) {
      onSchemaSelect(schemaId, targetTable);
    }
  };

  const handleAutoMap = async () => {
    if (!selectedSchemaId) return;
    
    setIsAutoMapping(true);
    try {
      const allSourceColumns = sourceTables.flatMap(t => t.columns);
      const mappings = autoMapper.mapAllColumns(allSourceColumns, selectedSchemaId);
      onAutoMap(mappings);
    } finally {
      setIsAutoMapping(false);
    }
  };

  const getConfidenceColor = (confidence: number | string) => {
    const score = typeof confidence === 'string' 
      ? (confidence === 'HIGH' ? 0.8 : confidence === 'MEDIUM' ? 0.5 : 0.3)
      : confidence;
    if (score >= 0.7) return 'text-emerald-400';
    if (score >= 0.4) return 'text-amber-400';
    return 'text-red-400';
  };

  const getConfidenceBg = (confidence: number | string) => {
    const score = typeof confidence === 'string' 
      ? (confidence === 'HIGH' ? 0.8 : confidence === 'MEDIUM' ? 0.5 : 0.3)
      : confidence;
    if (score >= 0.7) return 'bg-emerald-500/20 border-emerald-500/30';
    if (score >= 0.4) return 'bg-amber-500/20 border-amber-500/30';
    return 'bg-red-500/20 border-red-500/30';
  };

  const getMethodIcon = (name: string) => {
    switch (name) {
      case 'Statistical': return <BarChart3 size={16} />;
      case 'Semantic': return <Brain size={16} />;
      case 'Structural': return <Layers size={16} />;
      case 'Pattern': return <Regex size={16} />;
      case 'KnowledgeGraph': return <Network size={16} />;
      case 'CorrelationDependency': return <TrendingUp size={16} />;
      default: return <Activity size={16} />;
    }
  };

  // Compute Pearson correlation between two numeric arrays
  const computeCorrelation = (arr1: number[], arr2: number[]): number => {
    const n = Math.min(arr1.length, arr2.length);
    if (n < 3) return 0;
    
    const mean1 = arr1.slice(0, n).reduce((a, b) => a + b, 0) / n;
    const mean2 = arr2.slice(0, n).reduce((a, b) => a + b, 0) / n;
    
    let num = 0, den1 = 0, den2 = 0;
    for (let i = 0; i < n; i++) {
      const d1 = arr1[i] - mean1;
      const d2 = arr2[i] - mean2;
      num += d1 * d2;
      den1 += d1 * d1;
      den2 += d2 * d2;
    }
    
    const denominator = Math.sqrt(den1 * den2);
    return denominator === 0 ? 0 : num / denominator;
  };

  // Build correlation matrix from CSV data
  const buildCorrelationMatrixFromData = (headers: string[], data: any[][]): { col1: string; col2: string; correlation: number }[] => {
    const correlations: { col1: string; col2: string; correlation: number }[] = [];
    
    // Find numeric columns
    const numericColIndices: number[] = [];
    headers.forEach((_, idx) => {
      const values = data.map(row => parseFloat(row[idx])).filter(v => !isNaN(v));
      if (values.length > data.length * 0.5) { // At least 50% numeric
        numericColIndices.push(idx);
      }
    });
    
    // Compute correlations between all numeric column pairs
    for (let i = 0; i < numericColIndices.length; i++) {
      for (let j = i + 1; j < numericColIndices.length; j++) {
        const idx1 = numericColIndices[i];
        const idx2 = numericColIndices[j];
        
        const values1 = data.map(row => parseFloat(row[idx1])).filter(v => !isNaN(v));
        const values2 = data.map(row => parseFloat(row[idx2])).filter(v => !isNaN(v));
        
        const corr = computeCorrelation(values1, values2);
        
        // Only store significant correlations (|r| > 0.3)
        if (Math.abs(corr) > 0.3) {
          correlations.push({
            col1: headers[idx1],
            col2: headers[idx2],
            correlation: corr
          });
        }
      }
    }
    
    // Sort by absolute correlation strength
    return correlations.sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));
  };

  // Handle sample output file upload
  const handleSampleOutputUpload = async (schemaId: string, file: File) => {
    const text = await file.text();
    const lines = text.split('\n').filter(line => line.trim());
    
    if (lines.length < 2) return;
    
    // Parse CSV
    const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
    const data = lines.slice(1).map(line => {
      // Handle quoted CSV values
      const values: string[] = [];
      let current = '';
      let inQuotes = false;
      
      for (const char of line) {
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
          values.push(current.trim());
          current = '';
        } else {
          current += char;
        }
      }
      values.push(current.trim());
      return values;
    });
    
    // Compute correlations
    const correlations = buildCorrelationMatrixFromData(headers, data);
    
    setSampleOutputFiles(prev => ({
      ...prev,
      [schemaId]: {
        fileName: file.name,
        headers,
        data,
        correlations
      }
    }));
    
    // Send correlations to the analyzer for matching
    enterpriseSchemaAnalyzer.setSampleOutputCorrelations(schemaId, correlations);
    
    // Re-run analysis with sample data
    console.log(`Loaded sample output for ${schemaId}:`, {
      rows: data.length,
      columns: headers.length,
      correlations: correlations.length
    });

    // Trigger re-analysis
    if (sourceMetadata.length > 0) {
      const results = enterpriseSchemaAnalyzer.analyzeAll(sourceTables, sourceMetadata);
      setAnalysisResults(results);
    }
  };

  // Handle removing sample output file
  const handleRemoveSampleOutput = (schemaId: string) => {
    setSampleOutputFiles(prev => {
      const next = { ...prev };
      delete next[schemaId];
      return next;
    });
    
    // Clear from analyzer
    enterpriseSchemaAnalyzer.clearSampleOutputCorrelations(schemaId);
    
    // Re-run analysis
    if (sourceMetadata.length > 0) {
      const results = enterpriseSchemaAnalyzer.analyzeAll(sourceTables, sourceMetadata);
      setAnalysisResults(results);
    }
  };

  const selectedResult = analysisResults.find(r => r.schemaId === expandedSchema);

  return (
    <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-hidden">
      {/* Header */}
      <div className="p-4 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-gradient-to-br from-indigo-600/30 to-purple-600/30 rounded-lg">
            <Target className="text-indigo-400" size={20} />
          </div>
          <div>
            <h3 className="font-semibold text-white flex items-center gap-2">
              Enterprise Schema Matching
              <span className="text-[10px] px-2 py-0.5 bg-purple-600/30 text-purple-300 rounded-full">
                Multi-Signal Analysis
              </span>
            </h3>
            <p className="text-xs text-slate-500">
              {isAnalyzing ? 'Analyzing...' : `${analysisResults.length} schemas analyzed using 5 methods`}
            </p>
          </div>
        </div>
        
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowMethodConfig(!showMethodConfig)}
            className={`p-2 rounded-lg transition-colors ${
              showMethodConfig ? 'bg-indigo-600/30 text-indigo-300' : 'text-slate-400 hover:bg-slate-800'
            }`}
            title="Configure Analysis Methods"
          >
            <Settings size={18} />
          </button>
          
          {selectedSchemaId && (
            <button
              onClick={handleAutoMap}
              disabled={isAutoMapping}
              className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-indigo-600 to-purple-600 text-white rounded-lg font-medium text-sm hover:from-indigo-500 hover:to-purple-500 transition-all disabled:opacity-50"
            >
              {isAutoMapping ? (
                <>
                  <div className="animate-spin w-4 h-4 border-2 border-white/30 border-t-white rounded-full" />
                  Mapping...
                </>
              ) : (
                <>
                  <Sparkles size={16} />
                  Auto-Map All
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Method Configuration Panel */}
      {showMethodConfig && (
        <div className="p-4 bg-slate-950 border-b border-slate-800">
          <h4 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
            <Settings size={14} />
            Analysis Method Weights
          </h4>
          <div className="grid grid-cols-5 gap-3">
            {Object.entries(methodWeights).map(([method, weight]) => (
              <div key={method} className="bg-slate-900 rounded-lg p-3 border border-slate-800">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-indigo-400">{getMethodIcon(method)}</span>
                  <span className="text-xs font-medium text-white">{method}</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={(weight as number) * 100}
                  onChange={(e) => {
                    const newWeight = parseInt(e.target.value) / 100;
                    setMethodWeights(prev => ({ ...prev, [method]: newWeight }));
                    enterpriseSchemaAnalyzer.setMethodWeight(method, newWeight);
                  }}
                  className="w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                />
                <div className="text-[10px] text-slate-500 mt-1 text-center">
                  {Math.round((weight as number) * 100)}%
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Knowledge Map Summary */}
      {inputKnowledgeMap && (
        <div className="p-4 bg-gradient-to-r from-indigo-950/30 to-purple-950/30 border-b border-slate-800">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="p-2 bg-indigo-600/20 rounded-lg">
                <Network className="text-indigo-400" size={18} />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-white">Input Knowledge Map</h4>
                <p className="text-xs text-slate-400">
                  Detected Domain: <span className="text-indigo-300">{inputKnowledgeMap.detectedDomain}</span>
                  <span className="text-slate-500 ml-1">
                    ({Math.round(inputKnowledgeMap.domainConfidence * 100)}% confidence)
                  </span>
                </p>
              </div>
            </div>
            <div className="flex gap-4 text-xs">
              <div className="text-center">
                <div className="text-lg font-bold text-white">{inputKnowledgeMap.tables.length}</div>
                <div className="text-slate-500">Tables</div>
              </div>
              <div className="text-center">
                <div className="text-lg font-bold text-white">
                  {inputKnowledgeMap.tables.reduce((sum, t) => sum + t.statistics.columnCount, 0)}
                </div>
                <div className="text-slate-500">Columns</div>
              </div>
              <div className="text-center">
                <div className="text-lg font-bold text-emerald-400">
                  {inputKnowledgeMap.globalCorrelations.length}
                </div>
                <div className="text-slate-500">Correlations</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Loading State */}
      {isAnalyzing && (
        <div className="p-12 text-center">
          <div className="inline-flex items-center gap-3 px-6 py-3 bg-slate-800 rounded-xl">
            <div className="animate-spin w-5 h-5 border-2 border-indigo-500/30 border-t-indigo-500 rounded-full" />
            <span className="text-slate-300">Running multi-signal analysis...</span>
          </div>
        </div>
      )}

      {/* Schema Results List */}
      {!isAnalyzing && (
        <div className="divide-y divide-slate-800 max-h-[600px] overflow-y-auto">
          {analysisResults.map((result, index) => {
            const isExpanded = expandedSchema === result.schemaId;
            const isSelected = selectedSchemaId === result.schemaId;
            
            return (
              <div key={result.schemaId} className={`transition-colors ${isSelected ? 'bg-indigo-950/30' : ''}`}>
                {/* Schema Row */}
                <div 
                  className="p-4 flex items-center justify-between cursor-pointer hover:bg-slate-800/50"
                  onClick={() => handleSelectSchema(result.schemaId)}
                >
                  <div className="flex items-center gap-4">
                    {/* Rank Badge */}
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-sm ${
                      index === 0 ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' :
                      index === 1 ? 'bg-slate-500/20 text-slate-400 border border-slate-500/30' :
                      index === 2 ? 'bg-orange-700/20 text-orange-400 border border-orange-700/30' :
                      'bg-slate-800 text-slate-500'
                    }`}>
                      #{index + 1}
                    </div>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedSchema(isExpanded ? null : result.schemaId);
                      }}
                      className="text-slate-500 hover:text-white"
                    >
                      {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                    </button>
                    
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
                      isSelected ? 'border-indigo-500 bg-indigo-500' : 'border-slate-600'
                    }`}>
                      {isSelected && <CheckCircle size={12} className="text-white" />}
                    </div>
                    
                    <div>
                      <h4 className="font-medium text-white">{result.schemaName}</h4>
                      <div className="flex items-center gap-2 mt-1">
                        {/* Method Score Pills */}
                        <div className="flex gap-1">
                          {[
                            { name: 'Stat', score: result.methodScores.statistical.score },
                            { name: 'Sem', score: result.methodScores.semantic.score },
                            { name: 'Str', score: result.methodScores.structural.score },
                            { name: 'Pat', score: result.methodScores.pattern.score },
                            { name: 'KG', score: result.methodScores.knowledgeGraph.score },
                            { name: 'Corr', score: result.methodScores.correlationDependency.score },
                          ].map(m => (
                            <span 
                              key={m.name}
                              className={`text-[9px] px-1.5 py-0.5 rounded ${
                                m.score >= 0.7 ? 'bg-emerald-900/30 text-emerald-400' :
                                m.score >= 0.4 ? 'bg-amber-900/30 text-amber-400' :
                                'bg-slate-800 text-slate-500'
                              }`}
                              title={`${m.name}: ${Math.round(m.score * 100)}%`}
                            >
                              {m.name}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-6">
                    {/* Coverage */}
                    <div className="text-right">
                      <div className="flex items-center gap-2">
                        <span className={`text-lg font-bold ${getConfidenceColor(result.coverage.percentage / 100)}`}>
                          {result.coverage.matched}
                        </span>
                        <span className="text-slate-500 text-sm">/ {result.coverage.total}</span>
                      </div>
                      <p className="text-xs text-slate-500">{Math.round(result.coverage.percentage)}% coverage</p>
                    </div>
                    
                    {/* Overall Score */}
                    <div className={`px-4 py-2 rounded-xl border ${getConfidenceBg(result.confidence)}`}>
                      <div className="flex items-center gap-2">
                        <span className={`text-xl font-bold ${getConfidenceColor(result.confidence)}`}>
                          {Math.round(result.overallScore * 100)}%
                        </span>
                      </div>
                      <p className={`text-[10px] font-medium ${getConfidenceColor(result.confidence)}`}>
                        {result.confidence} CONFIDENCE
                      </p>
                    </div>
                  </div>
                </div>

                {/* Expanded Analysis Details */}
                {isExpanded && (
                  <div className="px-4 pb-4 pl-16">
                    <div className="bg-slate-950 rounded-xl border border-slate-800 overflow-hidden">
                      {/* Tabs */}
                      <div className="flex border-b border-slate-800">
                        {[
                          { id: 'overview', label: 'Overview', icon: <PieChart size={14} /> },
                          { id: 'methods', label: 'Methods', icon: <Activity size={14} /> },
                          { id: 'columns', label: 'Columns', icon: <Layers size={14} /> },
                          { id: 'correlations', label: 'Correlations', icon: <Link2 size={14} /> },
                          { id: 'quality', label: 'Quality', icon: <CheckCircle2 size={14} /> },
                        ].map(tab => (
                          <button
                            key={tab.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveTab(tab.id as AnalysisTab);
                            }}
                            className={`flex items-center gap-2 px-4 py-3 text-xs font-medium transition-colors ${
                              activeTab === tab.id 
                                ? 'text-indigo-400 border-b-2 border-indigo-400 bg-indigo-950/30' 
                                : 'text-slate-500 hover:text-white'
                            }`}
                          >
                            {tab.icon}
                            {tab.label}
                          </button>
                        ))}
                      </div>

                      {/* Tab Content */}
                      <div className="p-4">
                        {/* Overview Tab */}
                        {activeTab === 'overview' && (
                          <div className="space-y-4">
                            {/* Reasoning */}
                            <div>
                              <h5 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                                Analysis Summary
                              </h5>
                              <div className="space-y-1">
                                {result.reasoning.map((r, i) => (
                                  <div key={i} className="flex items-center gap-2 text-sm">
                                    {r.startsWith('✓') ? (
                                      <CheckCircle2 size={14} className="text-emerald-400 flex-shrink-0" />
                                    ) : r.startsWith('⚠') ? (
                                      <AlertTriangle size={14} className="text-amber-400 flex-shrink-0" />
                                    ) : (
                                      <Circle size={14} className="text-slate-500 flex-shrink-0" />
                                    )}
                                    <span className="text-slate-300">{r.replace(/^[✓⚠~]\s*/, '')}</span>
                                  </div>
                                ))}
                              </div>
                            </div>

                            {/* Recommendations */}
                            {result.recommendations.length > 0 && (
                              <div>
                                <h5 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                                  Recommendations
                                </h5>
                                <div className="space-y-1">
                                  {result.recommendations.map((r, i) => (
                                    <div key={i} className="flex items-start gap-2 text-sm">
                                      <ArrowRight size={14} className="text-indigo-400 flex-shrink-0 mt-0.5" />
                                      <span className="text-slate-400">{r}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Quick Stats */}
                            <div className="grid grid-cols-4 gap-3 pt-2">
                              <div className="bg-slate-900 rounded-lg p-3 text-center">
                                <div className="text-2xl font-bold text-white">{result.coverage.matched}</div>
                                <div className="text-[10px] text-slate-500">Columns Matched</div>
                              </div>
                              <div className="bg-slate-900 rounded-lg p-3 text-center">
                                <div className="text-2xl font-bold text-emerald-400">
                                  {result.coverage.primaryKeysCovered}/{result.coverage.primaryKeysTotal}
                                </div>
                                <div className="text-[10px] text-slate-500">Primary Keys</div>
                              </div>
                              <div className="bg-slate-900 rounded-lg p-3 text-center">
                                <div className="text-2xl font-bold text-amber-400">
                                  {result.coverage.requiredCovered}/{result.coverage.requiredTotal}
                                </div>
                                <div className="text-[10px] text-slate-500">Required Cols</div>
                              </div>
                              <div className="bg-slate-900 rounded-lg p-3 text-center">
                                <div className="text-2xl font-bold text-red-400">
                                  {result.unmatchedSourceColumns.length}
                                </div>
                                <div className="text-[10px] text-slate-500">Unmatched</div>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Methods Tab */}
                        {activeTab === 'methods' && (
                          <div className="space-y-3">
                            {[
                              { name: 'Statistical', data: result.methodScores.statistical, icon: <BarChart3 size={16} /> },
                              { name: 'Semantic', data: result.methodScores.semantic, icon: <Brain size={16} /> },
                              { name: 'Structural', data: result.methodScores.structural, icon: <Layers size={16} /> },
                              { name: 'Pattern', data: result.methodScores.pattern, icon: <Regex size={16} /> },
                              { name: 'Knowledge Graph', data: result.methodScores.knowledgeGraph, icon: <Network size={16} /> },
                            ].map(method => (
                              <div key={method.name} className="bg-slate-900 rounded-lg p-3">
                                <div className="flex items-center justify-between mb-2">
                                  <div className="flex items-center gap-2">
                                    <span className="text-indigo-400">{method.icon}</span>
                                    <span className="text-sm font-medium text-white">{method.name}</span>
                                    <span className="text-[10px] text-slate-500">
                                      (weight: {Math.round(method.data.weight * 100)}%)
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <div className="w-32 h-2 bg-slate-800 rounded-full overflow-hidden">
                                      <div 
                                        className={`h-full rounded-full ${
                                          method.data.score >= 0.7 ? 'bg-emerald-500' :
                                          method.data.score >= 0.4 ? 'bg-amber-500' : 'bg-red-500'
                                        }`}
                                        style={{ width: `${method.data.score * 100}%` }}
                                      />
                                    </div>
                                    <span className={`text-sm font-bold ${getConfidenceColor(method.data.score)}`}>
                                      {Math.round(method.data.score * 100)}%
                                    </span>
                                  </div>
                                </div>
                                {method.data.details.length > 0 && (
                                  <div className="mt-2 pl-6 space-y-1">
                                    {method.data.details.slice(0, 3).map((detail, i) => (
                                      <p key={i} className="text-xs text-slate-400">• {detail}</p>
                                    ))}
                                    {method.data.details.length > 3 && (
                                      <p className="text-xs text-slate-500 italic">
                                        +{method.data.details.length - 3} more details
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Columns Tab */}
                        {activeTab === 'columns' && (
                          <div className="space-y-4">
                            {/* Matched Columns */}
                            <div>
                              <h5 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                                Matched Columns ({result.columnMatches.length})
                              </h5>
                              <div className="space-y-2 max-h-60 overflow-y-auto">
                                {result.columnMatches.map((match, i) => (
                                  <div key={i} className="flex items-center justify-between bg-slate-900 rounded-lg p-2">
                                    <div className="flex items-center gap-2">
                                      <span className="text-sm text-white font-mono">{match.sourceColumn}</span>
                                      <ArrowRight size={14} className="text-slate-500" />
                                      <span className="text-sm text-indigo-400 font-mono">{match.targetColumn}</span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <div className="flex gap-1">
                                        {match.matchReasons.map((reason, j) => (
                                          <span 
                                            key={j}
                                            className="text-[9px] px-1.5 py-0.5 bg-slate-800 text-slate-400 rounded"
                                            title={reason.explanation}
                                          >
                                            {reason.method.split(' ')[0]}
                                          </span>
                                        ))}
                                      </div>
                                      <span className={`text-xs font-bold ${getConfidenceColor(match.confidence)}`}>
                                        {Math.round(match.confidence * 100)}%
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>

                            {/* Unmatched Source Columns */}
                            {result.unmatchedSourceColumns.length > 0 && (
                              <div>
                                <h5 className="text-xs font-semibold text-amber-400 uppercase tracking-wider mb-2">
                                  Unmatched Source Columns ({result.unmatchedSourceColumns.length})
                                </h5>
                                <div className="flex flex-wrap gap-1">
                                  {result.unmatchedSourceColumns.map(col => (
                                    <span 
                                      key={col}
                                      className="text-xs px-2 py-1 bg-amber-900/30 text-amber-400 rounded font-mono"
                                    >
                                      {col}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Missing Target Columns */}
                            {result.unmatchedTargetColumns.length > 0 && (
                              <div>
                                <h5 className="text-xs font-semibold text-red-400 uppercase tracking-wider mb-2">
                                  Missing Target Columns ({result.unmatchedTargetColumns.length})
                                </h5>
                                <div className="flex flex-wrap gap-1">
                                  {result.unmatchedTargetColumns.map(col => (
                                    <span 
                                      key={col}
                                      className="text-xs px-2 py-1 bg-red-900/30 text-red-400 rounded font-mono"
                                    >
                                      {col}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Correlations Tab */}
                        {activeTab === 'correlations' && (
                          <div className="space-y-4">
                            {/* Sample Output File Upload Section */}
                            <div className="bg-gradient-to-r from-purple-900/30 to-indigo-900/30 rounded-lg p-4 border border-purple-700/30">
                              <div className="flex items-center justify-between mb-3">
                                <div>
                                  <h5 className="text-sm font-semibold text-purple-300 flex items-center gap-2">
                                    <Database size={14} />
                                    Sample Output File (Optional)
                                  </h5>
                                  <p className="text-xs text-slate-400 mt-1">
                                    Upload an example CSV of the expected output to improve correlation matching
                                  </p>
                                </div>
                                {sampleOutputFiles[result.schemaId] && (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleRemoveSampleOutput(result.schemaId);
                                    }}
                                    className="text-xs text-red-400 hover:text-red-300 px-2 py-1 rounded hover:bg-red-900/30"
                                  >
                                    Remove
                                  </button>
                                )}
                              </div>
                              
                              {sampleOutputFiles[result.schemaId] ? (
                                <div className="space-y-3">
                                  <div className="flex items-center gap-2 text-emerald-400 text-sm">
                                    <CheckCircle2 size={14} />
                                    <span className="font-mono">{sampleOutputFiles[result.schemaId].fileName}</span>
                                    <span className="text-slate-500">
                                      ({sampleOutputFiles[result.schemaId].data.length} rows, {sampleOutputFiles[result.schemaId].headers.length} columns)
                                    </span>
                                  </div>
                                  
                                  {/* Sample Output Correlations */}
                                  {sampleOutputFiles[result.schemaId].correlations.length > 0 && (
                                    <div>
                                      <h6 className="text-xs font-medium text-purple-400 mb-2">
                                        Detected Correlations in Sample Output ({sampleOutputFiles[result.schemaId].correlations.length})
                                      </h6>
                                      <div className="grid grid-cols-2 gap-2 max-h-32 overflow-y-auto">
                                        {sampleOutputFiles[result.schemaId].correlations.slice(0, 10).map((corr, i) => (
                                          <div 
                                            key={i} 
                                            className={`flex items-center justify-between text-xs px-2 py-1.5 rounded ${
                                              corr.correlation > 0 
                                                ? 'bg-emerald-900/30 border border-emerald-800/30' 
                                                : 'bg-red-900/30 border border-red-800/30'
                                            }`}
                                          >
                                            <span className="font-mono text-slate-300 truncate max-w-[100px]" title={corr.col1}>
                                              {corr.col1}
                                            </span>
                                            <span className={corr.correlation > 0 ? 'text-emerald-500' : 'text-red-500'}>↔</span>
                                            <span className="font-mono text-slate-300 truncate max-w-[100px]" title={corr.col2}>
                                              {corr.col2}
                                            </span>
                                            <span className={`font-bold ${
                                              corr.correlation > 0.7 ? 'text-emerald-400' : 
                                              corr.correlation > 0 ? 'text-amber-400' : 
                                              corr.correlation < -0.7 ? 'text-red-400' : 'text-orange-400'
                                            }`}>
                                              {(corr.correlation * 100).toFixed(0)}%
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <label className="flex items-center justify-center gap-2 px-4 py-3 border-2 border-dashed border-purple-700/50 rounded-lg cursor-pointer hover:bg-purple-900/20 transition-colors">
                                  <input
                                    type="file"
                                    accept=".csv"
                                    className="hidden"
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => {
                                      e.stopPropagation();
                                      const file = e.target.files?.[0];
                                      if (file) {
                                        handleSampleOutputUpload(result.schemaId, file);
                                      }
                                    }}
                                  />
                                  <Database size={16} className="text-purple-400" />
                                  <span className="text-sm text-purple-300">Click to upload sample output CSV</span>
                                </label>
                              )}
                            </div>

                            {/* Divider */}
                            <div className="border-t border-slate-800" />

                            {result.methodScores.correlationDependency ? (
                              <>
                                {/* Correlation Score Header */}
                                <div className="flex items-center justify-between">
                                  <h5 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                                    Input Data Correlation Analysis
                                  </h5>
                                  <span className={`text-lg font-bold ${
                                    getConfidenceColor(result.methodScores.correlationDependency.score)
                                  }`}>
                                    {Math.round(result.methodScores.correlationDependency.score * 100)}%
                                  </span>
                                </div>

                                {/* Dependency Groups */}
                                {result.methodScores.correlationDependency.structuredDetails?.dependencyGroups && 
                                 result.methodScores.correlationDependency.structuredDetails.dependencyGroups.length > 0 && (
                                  <div>
                                    <h6 className="text-xs font-medium text-indigo-400 mb-2 flex items-center gap-1">
                                      <Link2 size={12} />
                                      Detected Dependency Groups
                                    </h6>
                                    <div className="space-y-2">
                                      {result.methodScores.correlationDependency.structuredDetails.dependencyGroups.map((group: any, i: number) => (
                                        <div key={i} className="bg-slate-900 rounded-lg p-3 border border-slate-800">
                                          <div className="flex items-center justify-between mb-2">
                                            <span className="text-xs font-medium text-cyan-400">
                                              Group {i + 1}: {group.columns?.length || 0} columns
                                            </span>
                                            <span className={`text-xs font-bold ${
                                              (group.avgCorrelation || 0) > 0.8 ? 'text-emerald-400' :
                                              (group.avgCorrelation || 0) > 0.5 ? 'text-amber-400' : 'text-slate-400'
                                            }`}>
                                              Avg Correlation: {((group.avgCorrelation || 0) * 100).toFixed(0)}%
                                            </span>
                                          </div>
                                          <div className="flex flex-wrap gap-1">
                                            {(group.columns || []).map((col: string) => (
                                              <span 
                                                key={col}
                                                className="text-[10px] px-2 py-1 bg-indigo-900/40 text-indigo-300 rounded-full font-mono"
                                              >
                                                {col}
                                              </span>
                                            ))}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {/* Correlation-Based Mapping Predictions from Sample Output */}
                                {sampleOutputFiles[result.schemaId]?.correlations.length > 0 && (
                                  <div className="bg-gradient-to-r from-cyan-900/20 to-blue-900/20 rounded-lg p-4 border border-cyan-700/30">
                                    <h6 className="text-xs font-semibold text-cyan-400 mb-3 flex items-center gap-2">
                                      <Sparkles size={14} />
                                      Correlation Pattern Matching (Input → Output)
                                    </h6>
                                    <p className="text-xs text-slate-400 mb-3">
                                      Comparing correlation patterns from your input data with the sample output to predict column mappings
                                    </p>
                                    
                                    {/* Find matching correlation patterns */}
                                    {(() => {
                                      const inputCorrs = result.methodScores.correlationDependency?.structuredDetails?.inputCorrelations || [];
                                      const outputCorrs = sampleOutputFiles[result.schemaId]?.correlations || [];
                                      
                                      // Try to match input correlation patterns to output patterns
                                      const matches: { inputPair: string; outputPair: string; inputCorr: number; outputCorr: number; similarity: number }[] = [];
                                      
                                      for (const inputC of inputCorrs) {
                                        for (const outputC of outputCorrs) {
                                          // Check if correlations are similar (same sign and close value)
                                          const inputVal = typeof inputC === 'object' ? (inputC.correlation || 0) : 0;
                                          const outputVal = outputC.correlation;
                                          
                                          if (Math.sign(inputVal) === Math.sign(outputVal) && 
                                              Math.abs(Math.abs(inputVal) - Math.abs(outputVal)) < 0.3) {
                                            const similarity = 1 - Math.abs(inputVal - outputVal);
                                            if (similarity > 0.5) {
                                              const inputPair = typeof inputC === 'object' 
                                                ? `${inputC.col1 || inputC.column1} ↔ ${inputC.col2 || inputC.column2}`
                                                : String(inputC);
                                              matches.push({
                                                inputPair,
                                                outputPair: `${outputC.col1} ↔ ${outputC.col2}`,
                                                inputCorr: inputVal,
                                                outputCorr: outputVal,
                                                similarity
                                              });
                                            }
                                          }
                                        }
                                      }
                                      
                                      // Sort by similarity
                                      matches.sort((a, b) => b.similarity - a.similarity);
                                      
                                      if (matches.length === 0) {
                                        return (
                                          <div className="text-xs text-slate-500 italic">
                                            No matching correlation patterns found between input and sample output
                                          </div>
                                        );
                                      }
                                      
                                      return (
                                        <div className="space-y-2 max-h-40 overflow-y-auto">
                                          {matches.slice(0, 8).map((match, i) => (
                                            <div key={i} className="flex items-center gap-3 text-xs bg-slate-900/50 rounded-lg px-3 py-2">
                                              <div className="flex items-center gap-1 flex-1">
                                                <span className="text-slate-300 font-mono truncate" title={match.inputPair}>
                                                  {match.inputPair}
                                                </span>
                                                <span className={`font-bold ${match.inputCorr > 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                                  ({(match.inputCorr * 100).toFixed(0)}%)
                                                </span>
                                              </div>
                                              <ArrowRight size={14} className="text-cyan-500 flex-shrink-0" />
                                              <div className="flex items-center gap-1 flex-1">
                                                <span className="text-cyan-300 font-mono truncate" title={match.outputPair}>
                                                  {match.outputPair}
                                                </span>
                                                <span className={`font-bold ${match.outputCorr > 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                                  ({(match.outputCorr * 100).toFixed(0)}%)
                                                </span>
                                              </div>
                                              <span className="text-amber-400 font-bold flex-shrink-0">
                                                {(match.similarity * 100).toFixed(0)}%
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      );
                                    })()}
                                  </div>
                                )}

                                {/* Expected Matches */}
                                {result.methodScores.correlationDependency.structuredDetails?.expectedMatches && 
                                 result.methodScores.correlationDependency.structuredDetails.expectedMatches.length > 0 && (
                                  <div>
                                    <h6 className="text-xs font-medium text-emerald-400 mb-2 flex items-center gap-1">
                                      <CheckCircle2 size={12} />
                                      Expected Correlation Matches
                                    </h6>
                                    <div className="grid grid-cols-1 gap-2">
                                      {result.methodScores.correlationDependency.structuredDetails.expectedMatches.slice(0, 5).map((match: any, i: number) => (
                                        <div key={i} className="flex items-center justify-between bg-emerald-900/20 rounded-lg px-3 py-2 border border-emerald-800/30">
                                          <div className="flex items-center gap-2">
                                            <span className="text-xs text-slate-400 font-mono">{match.column1}</span>
                                            <span className="text-emerald-500">↔</span>
                                            <span className="text-xs text-slate-400 font-mono">{match.column2}</span>
                                          </div>
                                          <div className="flex items-center gap-2">
                                            <span className="text-[10px] text-slate-500">expected</span>
                                            <span className={`text-xs font-bold ${
                                              match.actualCorrelation > 0.6 ? 'text-emerald-400' : 'text-amber-400'
                                            }`}>
                                              {(match.actualCorrelation * 100).toFixed(0)}%
                                            </span>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {/* Predicted Mappings */}
                                {result.methodScores.correlationDependency.structuredDetails?.predictedMappings && 
                                 result.methodScores.correlationDependency.structuredDetails.predictedMappings.length > 0 && (
                                  <div>
                                    <h6 className="text-xs font-medium text-cyan-400 mb-2 flex items-center gap-1">
                                      <Target size={12} />
                                      Correlation-Based Mapping Predictions
                                    </h6>
                                    <div className="grid grid-cols-1 gap-2">
                                      {result.methodScores.correlationDependency.structuredDetails.predictedMappings.slice(0, 5).map((pred: any, i: number) => (
                                        <div key={i} className="flex items-center justify-between bg-cyan-900/20 rounded-lg px-3 py-2 border border-cyan-800/30">
                                          <div className="flex items-center gap-2">
                                            <span className="text-xs text-white font-mono font-medium">{pred.sourceColumn}</span>
                                            <span className="text-cyan-500">→</span>
                                            <span className="text-xs text-cyan-300 font-mono font-medium">{pred.targetColumn}</span>
                                          </div>
                                          <div className="flex items-center gap-2">
                                            <span className="text-[10px] text-slate-500 max-w-[120px] truncate" title={pred.reason}>
                                              {pred.reason}
                                            </span>
                                            <span className={`text-xs font-bold ${
                                              pred.confidence > 0.7 ? 'text-emerald-400' : 
                                              pred.confidence > 0.4 ? 'text-amber-400' : 'text-slate-400'
                                            }`}>
                                              {(pred.confidence * 100).toFixed(0)}%
                                            </span>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {/* No Correlations Found */}
                                {(!result.methodScores.correlationDependency.structuredDetails?.dependencyGroups || 
                                  result.methodScores.correlationDependency.structuredDetails.dependencyGroups.length === 0) &&
                                 (!result.methodScores.correlationDependency.structuredDetails?.expectedMatches || 
                                  result.methodScores.correlationDependency.structuredDetails.expectedMatches.length === 0) && (
                                  <div className="flex items-center gap-2 text-slate-500 py-4">
                                    <AlertTriangle size={16} />
                                    <span className="text-sm">No significant correlations detected in this data</span>
                                  </div>
                                )}
                              </>
                            ) : (
                              <div className="flex items-center gap-2 text-slate-500 py-4">
                                <AlertTriangle size={16} />
                                <span className="text-sm">Correlation analysis not available for this schema</span>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Quality Tab */}
                        {activeTab === 'quality' && (
                          <div className="space-y-4">
                            <div className="flex items-center justify-between">
                              <h5 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                                Data Quality Compatibility
                              </h5>
                              <span className={`text-lg font-bold ${
                                getConfidenceColor(result.qualityCompatibility.score)
                              }`}>
                                {Math.round(result.qualityCompatibility.score * 100)}%
                              </span>
                            </div>

                            {result.qualityCompatibility.issues.length > 0 && (
                              <div>
                                <h6 className="text-xs font-medium text-red-400 mb-2 flex items-center gap-1">
                                  <XCircle size={12} />
                                  Issues ({result.qualityCompatibility.issues.length})
                                </h6>
                                <div className="space-y-1">
                                  {result.qualityCompatibility.issues.map((issue, i) => (
                                    <p key={i} className="text-xs text-slate-400 pl-4">• {issue}</p>
                                  ))}
                                </div>
                              </div>
                            )}

                            {result.qualityCompatibility.warnings.length > 0 && (
                              <div>
                                <h6 className="text-xs font-medium text-amber-400 mb-2 flex items-center gap-1">
                                  <AlertTriangle size={12} />
                                  Warnings ({result.qualityCompatibility.warnings.length})
                                </h6>
                                <div className="space-y-1">
                                  {result.qualityCompatibility.warnings.map((warning, i) => (
                                    <p key={i} className="text-xs text-slate-400 pl-4">• {warning}</p>
                                  ))}
                                </div>
                              </div>
                            )}

                            {result.qualityCompatibility.issues.length === 0 && 
                             result.qualityCompatibility.warnings.length === 0 && (
                              <div className="flex items-center gap-2 text-emerald-400">
                                <CheckCircle2 size={16} />
                                <span className="text-sm">No quality issues detected</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Action Button */}
                      <div className="p-3 bg-slate-900 border-t border-slate-800">
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectSchema(result.schemaId);
                            handleAutoMap();
                          }}
                          className="w-full py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white text-sm font-medium rounded-lg transition-all flex items-center justify-center gap-2"
                        >
                          <Sparkles size={16} />
                          Select & Auto-Map to {result.schemaName}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Legend / Help */}
      <div className="p-4 bg-slate-950 border-t border-slate-800">
        <div className="flex items-start gap-3">
          <Info size={14} className="text-blue-400 mt-0.5 flex-shrink-0" />
          <div className="text-xs text-slate-500 space-y-1">
            <p>
              <strong className="text-slate-400">Multi-Signal Analysis:</strong> Combines 5 analytical methods for robust schema matching
            </p>
            <div className="flex gap-4 mt-2">
              <span className="flex items-center gap-1">
                <BarChart3 size={12} className="text-indigo-400" /> Statistical
              </span>
              <span className="flex items-center gap-1">
                <Brain size={12} className="text-indigo-400" /> Semantic
              </span>
              <span className="flex items-center gap-1">
                <Layers size={12} className="text-indigo-400" /> Structural
              </span>
              <span className="flex items-center gap-1">
                <Regex size={12} className="text-indigo-400" /> Pattern
              </span>
              <span className="flex items-center gap-1">
                <Network size={12} className="text-indigo-400" /> Knowledge Graph
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default EnterpriseSchemaSelector;
