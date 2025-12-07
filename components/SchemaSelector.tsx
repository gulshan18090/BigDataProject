import React, { useState, useMemo } from 'react';
import { TableDef, ColumnDef, DataType } from '../types';
import { schemaRegistry, SchemaDefinition } from '../services/schemaRegistry';
import { autoMapper } from '../services/autoMapper';
import { smartMatcher, SchemaMatchResult } from '../services/smartMatcher';
import { Database, CheckCircle, XCircle, Zap, ChevronDown, ChevronRight, Info, Sparkles } from 'lucide-react';

interface SchemaSelectorProps {
  sourceTables: TableDef[];
  onSchemaSelect: (schemaId: string, targetTable: TableDef) => void;
  onAutoMap: (mappings: any[]) => void;
}

export const SchemaSelector: React.FC<SchemaSelectorProps> = ({
  sourceTables,
  onSchemaSelect,
  onAutoMap
}) => {
  const [selectedSchemaId, setSelectedSchemaId] = useState<string | null>(null);
  const [expandedSchema, setExpandedSchema] = useState<string | null>(null);
  const [isAutoMapping, setIsAutoMapping] = useState(false);

  // Get all source columns
  const allSourceColumns = useMemo(() => {
    return sourceTables.flatMap(t => t.columns);
  }, [sourceTables]);

  // Score each schema using SmartMatcher
  const schemaScores: SchemaMatchResult[] = useMemo(() => {
    return smartMatcher.match(sourceTables);
  }, [sourceTables]);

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
      const mappings = autoMapper.mapAllColumns(allSourceColumns, selectedSchemaId);
      onAutoMap(mappings);
    } finally {
      setIsAutoMapping(false);
    }
  };

  const getConfidenceColor = (confidence: number) => {
    if (confidence >= 0.8) return 'text-emerald-400';
    if (confidence >= 0.5) return 'text-amber-400';
    return 'text-slate-400';
  };

  const getConfidenceBg = (confidence: number) => {
    if (confidence >= 0.8) return 'bg-emerald-500/20';
    if (confidence >= 0.5) return 'bg-amber-500/20';
    return 'bg-slate-500/20';
  };

  return (
    <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-hidden">
      <div className="p-4 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-indigo-600/20 rounded-lg">
            <Database className="text-indigo-400" size={20} />
          </div>
          <div>
            <h3 className="font-semibold text-white">Target Schema Selection</h3>
            <p className="text-xs text-slate-500">AI-recommended schemas based on your data structure</p>
          </div>
        </div>
        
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

      <div className="divide-y divide-slate-800">
        {schemaScores.map((score) => {
          const isExpanded = expandedSchema === score.schemaId;
          const isSelected = selectedSchemaId === score.schemaId;
          const matchPct = Math.round(score.coverage * 100);
          
          return (
            <div key={score.schemaId} className={`transition-colors ${isSelected ? 'bg-indigo-950/30' : ''}`}>
              <div 
                className="p-4 flex items-center justify-between cursor-pointer hover:bg-slate-800/50"
                onClick={() => handleSelectSchema(score.schemaId)}
              >
                <div className="flex items-center gap-4">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpandedSchema(isExpanded ? null : score.schemaId);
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
                    <h4 className="font-medium text-white">{score.schemaName}</h4>
                    <div className="flex gap-2 mt-1">
                      {score.reasoning.slice(0, 2).map((reason, i) => (
                        <span key={i} className="text-[10px] px-1.5 py-0.5 bg-slate-800 rounded text-slate-400">
                          {reason}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-6">
                  <div className="text-right">
                    <div className="flex items-center gap-2">
                      <span className={`text-lg font-bold ${getConfidenceColor(score.confidence)}`}>
                        {score.matchCount}
                      </span>
                      <span className="text-slate-500 text-sm">/ {score.totalColumns} columns</span>
                    </div>
                    <p className="text-xs text-slate-500">{matchPct}% coverage</p>
                  </div>
                  
                  <div className={`px-3 py-1.5 rounded-lg ${getConfidenceBg(score.confidence)}`}>
                    <span className={`text-sm font-semibold ${getConfidenceColor(score.confidence)}`}>
                      {Math.round(score.confidence * 100)}%
                    </span>
                    <p className="text-[10px] text-slate-500 uppercase">Confidence</p>
                  </div>
                </div>
              </div>

              {/* Expanded Match Details */}
              {isExpanded && (
                <div className="px-4 pb-4 pl-16">
                  <div className="bg-slate-950 rounded-lg border border-slate-800 overflow-hidden p-4">
                    <h5 className="text-xs font-semibold text-slate-400 mb-3 uppercase tracking-wider">Analysis Details</h5>
                    
                    <div className="grid grid-cols-2 gap-4 mb-4">
                      <div>
                        <p className="text-xs text-slate-500">Strong Matches (PKs)</p>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {score.strongMatches.length > 0 ? (
                            score.strongMatches.map(m => (
                              <span key={m} className="px-2 py-1 bg-emerald-900/30 text-emerald-400 rounded text-xs border border-emerald-800">
                                {m}
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-slate-600 italic">None detected</span>
                          )}
                        </div>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Reasoning</p>
                        <ul className="mt-1 space-y-1">
                          {score.reasoning.map((r, i) => (
                            <li key={i} className="text-xs text-slate-300 flex items-center gap-1">
                              <span className="w-1 h-1 bg-indigo-500 rounded-full"></span>
                              {r}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectSchema(score.schemaId);
                        handleAutoMap();
                      }}
                      className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs rounded transition-colors"
                    >
                      Select & Auto-Map to {score.schemaName}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Help Text */}
      <div className="p-3 bg-slate-950 border-t border-slate-800 flex items-start gap-2">
        <Info size={14} className="text-blue-400 mt-0.5 flex-shrink-0" />
        <p className="text-xs text-slate-500">
          Schemas are ranked by AI confidence. High confidence (80%+) indicates a strong match with your input file structure.
        </p>
      </div>
    </div>
  );
};
