import React, { useState, useMemo } from 'react';
import { dataProfiler, DataProfile, ColumnProfile } from '../services/dataProfiler';

interface DataProfilerPanelProps {
  data: Record<string, any>[];
  tableName: string;
  onClose?: () => void;
}

export const DataProfilerPanel: React.FC<DataProfilerPanelProps> = ({ data, tableName, onClose }) => {
  const [selectedColumn, setSelectedColumn] = useState<string | null>(null);
  const [view, setView] = useState<'overview' | 'columns' | 'correlations'>('overview');
  
  const profile = useMemo(() => {
    return dataProfiler.profileData(data, tableName);
  }, [data, tableName]);
  
  const getQualityColor = (score: number) => {
    if (score >= 90) return 'text-green-400';
    if (score >= 70) return 'text-yellow-400';
    if (score >= 50) return 'text-orange-400';
    return 'text-red-400';
  };
  
  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'number': return '🔢';
      case 'string': return '📝';
      case 'date': return '📅';
      case 'boolean': return '✅';
      default: return '❓';
    }
  };
  
  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'high': return 'bg-red-500/20 text-red-400 border-red-500/30';
      case 'medium': return 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30';
      case 'low': return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
      default: return 'bg-gray-500/20 text-gray-400 border-gray-500/30';
    }
  };
  
  return (
    <div className="bg-slate-900 rounded-xl border border-slate-700 overflow-hidden">
      {/* Header */}
      <div className="px-6 py-4 bg-slate-800 border-b border-slate-700 flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            📊 Data Profile: {profile.tableName}
          </h2>
          <p className="text-slate-400 text-sm mt-1">
            {profile.rowCount.toLocaleString()} rows × {profile.columnCount} columns
          </p>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-center">
            <div className={`text-3xl font-bold ${getQualityColor(profile.overallQualityScore)}`}>
              {profile.overallQualityScore}%
            </div>
            <div className="text-xs text-slate-400">Quality Score</div>
          </div>
          {onClose && (
            <button onClick={onClose} className="text-slate-400 hover:text-white text-xl">×</button>
          )}
        </div>
      </div>
      
      {/* Tabs */}
      <div className="px-6 py-2 bg-slate-800/50 border-b border-slate-700 flex gap-4">
        {(['overview', 'columns', 'correlations'] as const).map(tab => (
          <button
            key={tab}
            onClick={() => setView(tab)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              view === tab 
                ? 'bg-indigo-500 text-white' 
                : 'text-slate-400 hover:text-white hover:bg-slate-700'
            }`}
          >
            {tab.charAt(0).toUpperCase() + tab.slice(1)}
          </button>
        ))}
      </div>
      
      {/* Content */}
      <div className="p-6 max-h-[600px] overflow-auto">
        {view === 'overview' && (
          <div className="space-y-6">
            {/* Summary Stats */}
            <div className="grid grid-cols-4 gap-4">
              <StatCard label="Total Rows" value={profile.rowCount.toLocaleString()} icon="📋" />
              <StatCard label="Total Columns" value={profile.columnCount.toString()} icon="📊" />
              <StatCard 
                label="Duplicate Rows" 
                value={`${profile.duplicateRows.toLocaleString()} (${profile.duplicatePercentage.toFixed(1)}%)`} 
                icon="📑" 
                alert={profile.duplicatePercentage > 5}
              />
              <StatCard 
                label="Quality Score" 
                value={`${profile.overallQualityScore}%`} 
                icon="⭐" 
                color={getQualityColor(profile.overallQualityScore)}
              />
            </div>
            
            {/* Column Type Distribution */}
            <div className="bg-slate-800 rounded-lg p-4">
              <h3 className="text-white font-medium mb-3">Column Types</h3>
              <div className="flex gap-2 flex-wrap">
                {['string', 'number', 'date', 'boolean', 'mixed'].map(type => {
                  const count = profile.columns.filter(c => c.dataType === type).length;
                  if (count === 0) return null;
                  return (
                    <span key={type} className="px-3 py-1 bg-slate-700 rounded-full text-sm">
                      {getTypeIcon(type)} {type}: {count}
                    </span>
                  );
                })}
              </div>
            </div>
            
            {/* Quality Issues */}
            <div className="bg-slate-800 rounded-lg p-4">
              <h3 className="text-white font-medium mb-3">Quality Issues</h3>
              <div className="space-y-2">
                {profile.columns.flatMap(col => 
                  col.qualityIssues.map((issue, i) => (
                    <div 
                      key={`${col.name}-${i}`}
                      className={`px-3 py-2 rounded border ${getSeverityColor(issue.severity)}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-medium">{col.name}</span>
                        <span className="text-xs uppercase">{issue.severity}</span>
                      </div>
                      <p className="text-sm opacity-80">{issue.description}</p>
                    </div>
                  ))
                )}
                {profile.columns.every(c => c.qualityIssues.length === 0) && (
                  <p className="text-green-400 text-sm">✅ No quality issues detected</p>
                )}
              </div>
            </div>
          </div>
        )}
        
        {view === 'columns' && (
          <div className="space-y-4">
            {/* Column List */}
            <div className="grid gap-3">
              {profile.columns.map(col => (
                <ColumnCard 
                  key={col.name} 
                  column={col} 
                  isSelected={selectedColumn === col.name}
                  onClick={() => setSelectedColumn(selectedColumn === col.name ? null : col.name)}
                />
              ))}
            </div>
          </div>
        )}
        
        {view === 'correlations' && (
          <div className="space-y-4">
            <h3 className="text-white font-medium">Column Correlations</h3>
            {profile.correlations && profile.correlations.length > 0 ? (
              <div className="space-y-2">
                {profile.correlations.map((corr, i) => (
                  <div key={i} className="flex items-center gap-4 p-3 bg-slate-800 rounded-lg">
                    <span className="text-slate-300">{corr.column1}</span>
                    <span className="text-slate-500">↔</span>
                    <span className="text-slate-300">{corr.column2}</span>
                    <div className="flex-1" />
                    <span className={`font-mono ${
                      Math.abs(corr.correlation) > 0.7 ? 'text-green-400' :
                      Math.abs(corr.correlation) > 0.5 ? 'text-yellow-400' : 'text-slate-400'
                    }`}>
                      {corr.correlation.toFixed(3)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-slate-400 text-sm">No significant correlations found</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

const StatCard: React.FC<{
  label: string;
  value: string;
  icon: string;
  alert?: boolean;
  color?: string;
}> = ({ label, value, icon, alert, color }) => (
  <div className={`p-4 rounded-lg ${alert ? 'bg-red-500/10 border border-red-500/30' : 'bg-slate-800'}`}>
    <div className="text-2xl mb-1">{icon}</div>
    <div className={`text-xl font-bold ${color || (alert ? 'text-red-400' : 'text-white')}`}>
      {value}
    </div>
    <div className="text-xs text-slate-400">{label}</div>
  </div>
);

const ColumnCard: React.FC<{
  column: ColumnProfile;
  isSelected: boolean;
  onClick: () => void;
}> = ({ column, isSelected, onClick }) => {
  const getQualityColor = (score: number) => {
    if (score >= 90) return 'bg-green-500';
    if (score >= 70) return 'bg-yellow-500';
    if (score >= 50) return 'bg-orange-500';
    return 'bg-red-500';
  };
  
  return (
    <div 
      className={`bg-slate-800 rounded-lg overflow-hidden cursor-pointer transition-all ${
        isSelected ? 'ring-2 ring-indigo-500' : 'hover:bg-slate-750'
      }`}
      onClick={onClick}
    >
      <div className="p-4 flex items-center gap-4">
        <div className="text-2xl">
          {column.dataType === 'number' ? '🔢' :
           column.dataType === 'date' ? '📅' :
           column.dataType === 'boolean' ? '✅' : '📝'}
        </div>
        <div className="flex-1">
          <div className="text-white font-medium">{column.name}</div>
          <div className="text-slate-400 text-sm">
            {column.dataType} • {column.uniqueCount.toLocaleString()} unique • {column.completeness.toFixed(1)}% complete
          </div>
        </div>
        <div className="text-right">
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${getQualityColor(column.qualityScore)}`} />
            <span className="text-slate-300">{column.qualityScore.toFixed(0)}%</span>
          </div>
          {column.qualityIssues.length > 0 && (
            <div className="text-xs text-red-400">
              {column.qualityIssues.length} issue(s)
            </div>
          )}
        </div>
      </div>
      
      {isSelected && (
        <div className="px-4 pb-4 pt-2 border-t border-slate-700 space-y-3">
          {/* Statistics */}
          <div className="grid grid-cols-4 gap-2 text-sm">
            <div>
              <div className="text-slate-400">Total</div>
              <div className="text-white">{column.totalCount.toLocaleString()}</div>
            </div>
            <div>
              <div className="text-slate-400">Null</div>
              <div className="text-white">{column.nullCount.toLocaleString()}</div>
            </div>
            <div>
              <div className="text-slate-400">Unique</div>
              <div className="text-white">{column.uniqueCount.toLocaleString()}</div>
            </div>
            <div>
              <div className="text-slate-400">Uniqueness</div>
              <div className="text-white">{column.uniqueness.toFixed(1)}%</div>
            </div>
          </div>
          
          {/* Numeric stats */}
          {column.dataType === 'number' && column.min !== undefined && (
            <div className="grid grid-cols-4 gap-2 text-sm">
              <div>
                <div className="text-slate-400">Min</div>
                <div className="text-white">{column.min?.toLocaleString()}</div>
              </div>
              <div>
                <div className="text-slate-400">Max</div>
                <div className="text-white">{column.max?.toLocaleString()}</div>
              </div>
              <div>
                <div className="text-slate-400">Mean</div>
                <div className="text-white">{column.mean?.toFixed(2)}</div>
              </div>
              <div>
                <div className="text-slate-400">Std Dev</div>
                <div className="text-white">{column.stdDev?.toFixed(2)}</div>
              </div>
            </div>
          )}
          
          {/* Top Values */}
          {column.topValues.length > 0 && (
            <div>
              <div className="text-slate-400 text-sm mb-2">Top Values</div>
              <div className="flex flex-wrap gap-1">
                {column.topValues.slice(0, 5).map((tv, i) => (
                  <span key={i} className="px-2 py-1 bg-slate-700 rounded text-xs">
                    {tv.value.length > 20 ? tv.value.slice(0, 20) + '...' : tv.value}
                    <span className="text-slate-400 ml-1">({tv.count})</span>
                  </span>
                ))}
              </div>
            </div>
          )}
          
          {/* Quality Issues */}
          {column.qualityIssues.length > 0 && (
            <div>
              <div className="text-slate-400 text-sm mb-2">Issues</div>
              <div className="space-y-1">
                {column.qualityIssues.map((issue, i) => (
                  <div key={i} className={`text-xs px-2 py-1 rounded ${
                    issue.severity === 'high' ? 'bg-red-500/20 text-red-400' :
                    issue.severity === 'medium' ? 'bg-yellow-500/20 text-yellow-400' :
                    'bg-blue-500/20 text-blue-400'
                  }`}>
                    {issue.description}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default DataProfilerPanel;
