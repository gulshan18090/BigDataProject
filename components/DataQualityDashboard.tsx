import React, { useState, useMemo } from 'react';
import { dataProfiler } from '../services/dataProfiler';
import { dataQualityService, DataQualityReport, QualityDimension } from '../services/dataQuality';

interface DataQualityDashboardProps {
  data: Record<string, any>[];
  tableName: string;
  onClose?: () => void;
}

export const DataQualityDashboard: React.FC<DataQualityDashboardProps> = ({ data, tableName, onClose }) => {
  const [selectedDimension, setSelectedDimension] = useState<string | null>(null);
  
  const report = useMemo(() => {
    const profile = dataProfiler.profileData(data, tableName);
    return dataQualityService.generateQualityReport(profile);
  }, [data, tableName]);
  
  const getQualityLevelColor = (level: string) => {
    switch (level) {
      case 'excellent': return 'text-green-400 bg-green-500/10 border-green-500/30';
      case 'good': return 'text-blue-400 bg-blue-500/10 border-blue-500/30';
      case 'fair': return 'text-yellow-400 bg-yellow-500/10 border-yellow-500/30';
      case 'poor': return 'text-orange-400 bg-orange-500/10 border-orange-500/30';
      case 'critical': return 'text-red-400 bg-red-500/10 border-red-500/30';
      default: return 'text-slate-400 bg-slate-500/10 border-slate-500/30';
    }
  };
  
  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case 'critical': return 'bg-red-500 text-white';
      case 'high': return 'bg-orange-500 text-white';
      case 'medium': return 'bg-yellow-500 text-black';
      case 'low': return 'bg-blue-500 text-white';
      default: return 'bg-slate-500 text-white';
    }
  };
  
  const getScoreColor = (score: number) => {
    if (score >= 90) return '#22c55e';
    if (score >= 70) return '#eab308';
    if (score >= 50) return '#f97316';
    return '#ef4444';
  };
  
  return (
    <div className="bg-slate-900 rounded-xl border border-slate-700 overflow-hidden">
      {/* Header */}
      <div className="px-6 py-4 bg-gradient-to-r from-indigo-900 to-purple-900 border-b border-slate-700">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              🎯 Data Quality Dashboard
            </h2>
            <p className="text-indigo-200 text-sm mt-1">{tableName}</p>
          </div>
          <div className="flex items-center gap-6">
            {/* Overall Score Gauge */}
            <div className="relative w-24 h-24">
              <svg className="w-full h-full transform -rotate-90">
                <circle
                  cx="48"
                  cy="48"
                  r="40"
                  fill="none"
                  stroke="#334155"
                  strokeWidth="8"
                />
                <circle
                  cx="48"
                  cy="48"
                  r="40"
                  fill="none"
                  stroke={getScoreColor(report.overallScore)}
                  strokeWidth="8"
                  strokeDasharray={`${(report.overallScore / 100) * 251.2} 251.2`}
                  strokeLinecap="round"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-bold text-white">{report.overallScore}</span>
                <span className="text-xs text-slate-400">Quality</span>
              </div>
            </div>
            
            <div className={`px-4 py-2 rounded-lg border ${getQualityLevelColor(report.summary.qualityLevel)}`}>
              <span className="font-medium capitalize">{report.summary.qualityLevel}</span>
            </div>
            
            {onClose && (
              <button onClick={onClose} className="text-slate-400 hover:text-white text-xl">×</button>
            )}
          </div>
        </div>
      </div>
      
      <div className="p-6 max-h-[600px] overflow-auto space-y-6">
        {/* Issue Summary */}
        <div className="grid grid-cols-3 gap-4">
          <IssueCard 
            label="High Priority" 
            count={report.summary.issueCount.high} 
            color="red"
            icon="🚨"
          />
          <IssueCard 
            label="Medium Priority" 
            count={report.summary.issueCount.medium} 
            color="yellow"
            icon="⚠️"
          />
          <IssueCard 
            label="Low Priority" 
            count={report.summary.issueCount.low} 
            color="blue"
            icon="ℹ️"
          />
        </div>
        
        {/* Quality Dimensions */}
        <div className="bg-slate-800 rounded-lg p-4">
          <h3 className="text-white font-medium mb-4">Quality Dimensions</h3>
          <div className="space-y-3">
            {report.dimensions.map(dim => (
              <DimensionBar
                key={dim.name}
                dimension={dim}
                isSelected={selectedDimension === dim.name}
                onClick={() => setSelectedDimension(selectedDimension === dim.name ? null : dim.name)}
              />
            ))}
          </div>
        </div>
        
        {/* Recommendations */}
        {report.recommendations.length > 0 && (
          <div className="bg-slate-800 rounded-lg p-4">
            <h3 className="text-white font-medium mb-4">🎯 Recommendations</h3>
            <div className="space-y-3">
              {report.recommendations.map((rec, i) => (
                <div key={i} className="bg-slate-700/50 rounded-lg p-4 border border-slate-600">
                  <div className="flex items-start gap-3">
                    <span className={`px-2 py-1 rounded text-xs font-medium ${getPriorityColor(rec.priority)}`}>
                      {rec.priority.toUpperCase()}
                    </span>
                    <div className="flex-1">
                      <h4 className="text-white font-medium">{rec.title}</h4>
                      <p className="text-slate-400 text-sm mt-1">{rec.description}</p>
                      <div className="mt-3 p-3 bg-slate-800 rounded text-sm">
                        <div className="text-slate-400 mb-1">Impact:</div>
                        <div className="text-slate-300">{rec.impact}</div>
                        <div className="text-slate-400 mt-2 mb-1">Suggested Action:</div>
                        <div className="text-indigo-400">{rec.suggestedAction}</div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        
        {/* Top Issues */}
        {report.summary.topIssues.length > 0 && (
          <div className="bg-slate-800 rounded-lg p-4">
            <h3 className="text-white font-medium mb-3">⚠️ Top Issues</h3>
            <div className="space-y-2">
              {report.summary.topIssues.map((issue, i) => (
                <div key={i} className="flex items-center gap-2 text-sm">
                  <span className="text-red-400">•</span>
                  <span className="text-slate-300">{issue}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        
        {/* Score Breakdown */}
        <div className="bg-slate-800 rounded-lg p-4">
          <h3 className="text-white font-medium mb-4">Score Calculation</h3>
          <div className="space-y-2 text-sm">
            {report.dimensions.map(dim => (
              <div key={dim.name} className="flex items-center justify-between">
                <span className="text-slate-400 capitalize">{dim.name}</span>
                <div className="flex items-center gap-4">
                  <span className="text-slate-500">Weight: {(dim.weight * 100).toFixed(0)}%</span>
                  <span className="text-white w-16 text-right">{dim.score.toFixed(1)}</span>
                  <span className="text-slate-400 w-20 text-right">
                    = {(dim.score * dim.weight).toFixed(1)}
                  </span>
                </div>
              </div>
            ))}
            <div className="border-t border-slate-700 pt-2 mt-2 flex items-center justify-between font-medium">
              <span className="text-white">Total Score</span>
              <span className="text-indigo-400">{report.overallScore.toFixed(1)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const IssueCard: React.FC<{
  label: string;
  count: number;
  color: 'red' | 'yellow' | 'blue';
  icon: string;
}> = ({ label, count, color, icon }) => {
  const colorClasses = {
    red: 'bg-red-500/10 border-red-500/30 text-red-400',
    yellow: 'bg-yellow-500/10 border-yellow-500/30 text-yellow-400',
    blue: 'bg-blue-500/10 border-blue-500/30 text-blue-400'
  };
  
  return (
    <div className={`p-4 rounded-lg border ${colorClasses[color]}`}>
      <div className="text-2xl mb-2">{icon}</div>
      <div className="text-3xl font-bold">{count}</div>
      <div className="text-sm opacity-80">{label}</div>
    </div>
  );
};

const DimensionBar: React.FC<{
  dimension: QualityDimension;
  isSelected: boolean;
  onClick: () => void;
}> = ({ dimension, isSelected, onClick }) => {
  const getBarColor = (score: number) => {
    if (score >= 90) return 'bg-green-500';
    if (score >= 70) return 'bg-yellow-500';
    if (score >= 50) return 'bg-orange-500';
    return 'bg-red-500';
  };
  
  return (
    <div 
      className={`rounded-lg overflow-hidden cursor-pointer transition-all ${
        isSelected ? 'ring-2 ring-indigo-500' : ''
      }`}
      onClick={onClick}
    >
      <div className="flex items-center gap-4 p-3 bg-slate-700/50">
        <div className="w-28 text-sm text-slate-300 capitalize">{dimension.name}</div>
        <div className="flex-1 h-4 bg-slate-600 rounded-full overflow-hidden">
          <div 
            className={`h-full ${getBarColor(dimension.score)} transition-all`}
            style={{ width: `${dimension.score}%` }}
          />
        </div>
        <div className="w-16 text-right text-white font-medium">
          {dimension.score.toFixed(1)}%
        </div>
      </div>
      
      {isSelected && (
        <div className="px-3 pb-3 bg-slate-700/30">
          <p className="text-slate-400 text-sm mb-2">{dimension.description}</p>
          <ul className="space-y-1">
            {dimension.details.map((detail, i) => (
              <li key={i} className="text-sm text-slate-300 flex items-start gap-2">
                <span className="text-slate-500">•</span>
                {detail}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default DataQualityDashboard;
