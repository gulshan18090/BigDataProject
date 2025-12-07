/**
 * Integrated Insights Panel
 * 
 * Displays unified insights from the Integrated Analytics Engine:
 * - Cross-system insights from Knowledge Graph + Pipeline + Statistics
 * - Smart recommendations
 * - Quality metrics
 * - Pattern detection
 * - Anomaly alerts
 */

import React, { useState, useMemo } from 'react';
import {
  IntegratedAnalyticsResult,
  UnifiedInsight,
  EnrichedRelationship,
  SmartRecommendation
} from '../services/integratedAnalytics';
import {
  AlertCircle,
  CheckCircle,
  Info,
  AlertTriangle,
  Lightbulb,
  TrendingUp,
  Link2,
  Database,
  Activity,
  GitBranch,
  Zap,
  ChevronRight,
  ChevronDown,
  ExternalLink,
  Target,
  Shield,
  Clock,
  BarChart2
} from 'lucide-react';

interface IntegratedInsightsPanelProps {
  result: IntegratedAnalyticsResult | null;
  recommendations: SmartRecommendation[];
  onApplyRecommendation?: (rec: SmartRecommendation) => void;
  onNavigateToRelationship?: (rel: EnrichedRelationship) => void;
  compact?: boolean;
}

export const IntegratedInsightsPanel: React.FC<IntegratedInsightsPanelProps> = ({
  result,
  recommendations,
  onApplyRecommendation,
  onNavigateToRelationship,
  compact = false
}) => {
  const [activeTab, setActiveTab] = useState<'insights' | 'relationships' | 'recommendations' | 'quality'>('insights');
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set(['critical', 'warning']));
  const [selectedInsight, setSelectedInsight] = useState<UnifiedInsight | null>(null);

  // Group insights by severity
  const groupedInsights = useMemo(() => {
    if (!result?.insights) return { critical: [], warning: [], success: [], info: [] };
    
    return {
      critical: result.insights.filter(i => i.severity === 'critical'),
      warning: result.insights.filter(i => i.severity === 'warning'),
      success: result.insights.filter(i => i.severity === 'success'),
      info: result.insights.filter(i => i.severity === 'info')
    };
  }, [result?.insights]);

  // Toggle section expansion
  const toggleSection = (section: string) => {
    const newExpanded = new Set(expandedSections);
    if (newExpanded.has(section)) {
      newExpanded.delete(section);
    } else {
      newExpanded.add(section);
    }
    setExpandedSections(newExpanded);
  };

  if (!result) {
    return (
      <div className="bg-slate-900 rounded-xl p-6 text-center">
        <Activity className="w-12 h-12 text-slate-600 mx-auto mb-4 animate-pulse" />
        <p className="text-slate-400">Run integrated analysis to see insights</p>
      </div>
    );
  }

  const getSeverityIcon = (severity: string) => {
    switch (severity) {
      case 'critical': return <AlertCircle className="text-red-400" size={16} />;
      case 'warning': return <AlertTriangle className="text-amber-400" size={16} />;
      case 'success': return <CheckCircle className="text-emerald-400" size={16} />;
      default: return <Info className="text-blue-400" size={16} />;
    }
  };

  const getSeverityBg = (severity: string) => {
    switch (severity) {
      case 'critical': return 'bg-red-900/30 border-red-700/50';
      case 'warning': return 'bg-amber-900/30 border-amber-700/50';
      case 'success': return 'bg-emerald-900/30 border-emerald-700/50';
      default: return 'bg-blue-900/30 border-blue-700/50';
    }
  };

  const getSourceBadge = (source: string) => {
    switch (source) {
      case 'knowledge_graph':
        return <span className="px-1.5 py-0.5 bg-purple-900/50 text-purple-300 rounded text-[10px]">KG</span>;
      case 'pipeline':
        return <span className="px-1.5 py-0.5 bg-blue-900/50 text-blue-300 rounded text-[10px]">Pipeline</span>;
      case 'statistics':
        return <span className="px-1.5 py-0.5 bg-emerald-900/50 text-emerald-300 rounded text-[10px]">Stats</span>;
      case 'user':
        return <span className="px-1.5 py-0.5 bg-amber-900/50 text-amber-300 rounded text-[10px]">User</span>;
      default:
        return <span className="px-1.5 py-0.5 bg-slate-700 text-slate-300 rounded text-[10px]">{source}</span>;
    }
  };

  return (
    <div className={`bg-slate-900 rounded-xl overflow-hidden ${compact ? 'max-h-96' : ''}`}>
      {/* Header with Quality Score */}
      <div className="bg-gradient-to-r from-indigo-900/50 to-purple-900/50 p-4 border-b border-slate-700">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-indigo-600/30 rounded-lg">
              <Zap className="text-indigo-400" size={20} />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-white">Integrated Insights</h3>
              <p className="text-xs text-slate-400">
                Powered by {result.systemsUsed.length} analysis systems • {result.executionTimeMs}ms
              </p>
            </div>
          </div>
          
          {/* Quality Score Badge */}
          <div className="flex items-center gap-4">
            <div className="text-center">
              <div className={`text-2xl font-bold ${
                result.unifiedQuality.overallScore >= 0.8 ? 'text-emerald-400' :
                result.unifiedQuality.overallScore >= 0.6 ? 'text-amber-400' :
                'text-red-400'
              }`}>
                {(result.unifiedQuality.overallScore * 100).toFixed(0)}%
              </div>
              <div className="text-[10px] text-slate-500 uppercase">Quality</div>
            </div>
          </div>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="flex border-b border-slate-700">
        {[
          { id: 'insights', label: 'Insights', icon: Lightbulb, count: result.insights.length },
          { id: 'relationships', label: 'Relationships', icon: Link2, count: result.enrichedRelationships.length },
          { id: 'recommendations', label: 'Recommendations', icon: Target, count: recommendations.length },
          { id: 'quality', label: 'Quality', icon: Shield }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`flex-1 flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium transition-colors ${
              activeTab === tab.id
                ? 'bg-slate-800 text-white border-b-2 border-indigo-500'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/50'
            }`}
          >
            <tab.icon size={14} />
            {tab.label}
            {tab.count !== undefined && (
              <span className="px-1.5 py-0.5 bg-slate-700 rounded text-[10px]">{tab.count}</span>
            )}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className={`overflow-y-auto ${compact ? 'max-h-64' : 'max-h-[60vh]'}`}>
        
        {/* ============================================================ */}
        {/* INSIGHTS TAB */}
        {/* ============================================================ */}
        {activeTab === 'insights' && (
          <div className="p-4 space-y-3">
            {/* Critical Issues */}
            {groupedInsights.critical.length > 0 && (
              <InsightSection
                title="Critical Issues"
                icon={<AlertCircle className="text-red-400" size={16} />}
                insights={groupedInsights.critical}
                severity="critical"
                isExpanded={expandedSections.has('critical')}
                onToggle={() => toggleSection('critical')}
                onSelectInsight={setSelectedInsight}
                getSeverityIcon={getSeverityIcon}
                getSeverityBg={getSeverityBg}
                getSourceBadge={getSourceBadge}
              />
            )}

            {/* Warnings */}
            {groupedInsights.warning.length > 0 && (
              <InsightSection
                title="Warnings"
                icon={<AlertTriangle className="text-amber-400" size={16} />}
                insights={groupedInsights.warning}
                severity="warning"
                isExpanded={expandedSections.has('warning')}
                onToggle={() => toggleSection('warning')}
                onSelectInsight={setSelectedInsight}
                getSeverityIcon={getSeverityIcon}
                getSeverityBg={getSeverityBg}
                getSourceBadge={getSourceBadge}
              />
            )}

            {/* Success */}
            {groupedInsights.success.length > 0 && (
              <InsightSection
                title="Success"
                icon={<CheckCircle className="text-emerald-400" size={16} />}
                insights={groupedInsights.success}
                severity="success"
                isExpanded={expandedSections.has('success')}
                onToggle={() => toggleSection('success')}
                onSelectInsight={setSelectedInsight}
                getSeverityIcon={getSeverityIcon}
                getSeverityBg={getSeverityBg}
                getSourceBadge={getSourceBadge}
              />
            )}

            {/* Info */}
            {groupedInsights.info.length > 0 && (
              <InsightSection
                title="Information"
                icon={<Info className="text-blue-400" size={16} />}
                insights={groupedInsights.info}
                severity="info"
                isExpanded={expandedSections.has('info')}
                onToggle={() => toggleSection('info')}
                onSelectInsight={setSelectedInsight}
                getSeverityIcon={getSeverityIcon}
                getSeverityBg={getSeverityBg}
                getSourceBadge={getSourceBadge}
              />
            )}

            {result.insights.length === 0 && (
              <div className="text-center py-8 text-slate-500">
                <CheckCircle className="w-12 h-12 mx-auto mb-2 opacity-50" />
                <p>No issues detected</p>
              </div>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* RELATIONSHIPS TAB */}
        {/* ============================================================ */}
        {activeTab === 'relationships' && (
          <div className="p-4 space-y-2">
            {result.enrichedRelationships.slice(0, 20).map((rel, i) => (
              <div
                key={rel.id}
                onClick={() => onNavigateToRelationship?.(rel)}
                className={`p-3 rounded-lg border cursor-pointer transition-all hover:bg-slate-800 ${
                  rel.unifiedType === 'exact_match' ? 'bg-emerald-900/20 border-emerald-700/50' :
                  rel.unifiedType === 'strong_relation' ? 'bg-blue-900/20 border-blue-700/50' :
                  rel.unifiedType === 'potential_link' ? 'bg-amber-900/20 border-amber-700/50' :
                  'bg-slate-800/50 border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="text-slate-500">{rel.sourceColumn.table}.</span>
                    <span className="text-blue-400 font-mono">{rel.sourceColumn.column}</span>
                    <span className="text-slate-500">↔</span>
                    <span className="text-slate-500">{rel.targetColumn.table}.</span>
                    <span className="text-green-400 font-mono">{rel.targetColumn.column}</span>
                  </div>
                  
                  <div className="flex items-center gap-2">
                    {rel.userConfirmed && (
                      <span className="px-1.5 py-0.5 bg-amber-900/50 text-amber-300 rounded text-[10px]">
                        USER ✓
                      </span>
                    )}
                    {rel.pipelineJoin && (
                      <span className="px-1.5 py-0.5 bg-blue-900/50 text-blue-300 rounded text-[10px]">
                        JOIN
                      </span>
                    )}
                    {rel.graphRelationship && rel.graphRelationship !== 'JOINS_ON' && (
                      <span className="px-1.5 py-0.5 bg-purple-900/50 text-purple-300 rounded text-[10px]">
                        {rel.graphRelationship}
                      </span>
                    )}
                    <span className={`px-2 py-0.5 rounded text-xs font-semibold ${
                      rel.unifiedConfidence >= 0.8 ? 'bg-emerald-900/50 text-emerald-300' :
                      rel.unifiedConfidence >= 0.5 ? 'bg-amber-900/50 text-amber-300' :
                      'bg-slate-700 text-slate-300'
                    }`}>
                      {(rel.unifiedConfidence * 100).toFixed(0)}%
                    </span>
                  </div>
                </div>
                
                {/* Voting methods badges */}
                {rel.joinVotingMethods && rel.joinVotingMethods.length > 0 && (
                  <div className="flex gap-1 mt-2">
                    {rel.joinVotingMethods.map(method => (
                      <span key={method} className="px-1.5 py-0.5 bg-slate-700/50 text-slate-400 rounded text-[10px]">
                        {method}
                      </span>
                    ))}
                  </div>
                )}
                
                {rel.recommendation && (
                  <p className="text-[10px] text-slate-500 mt-2 italic">
                    💡 {rel.recommendation}
                  </p>
                )}
              </div>
            ))}
            
            {result.enrichedRelationships.length > 20 && (
              <p className="text-center text-xs text-slate-500 py-2">
                +{result.enrichedRelationships.length - 20} more relationships
              </p>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* RECOMMENDATIONS TAB */}
        {/* ============================================================ */}
        {activeTab === 'recommendations' && (
          <div className="p-4 space-y-3">
            {recommendations.map((rec, i) => (
              <div
                key={rec.id}
                className={`p-4 rounded-lg border ${
                  rec.priority === 'high' ? 'bg-red-900/20 border-red-700/50' :
                  rec.priority === 'medium' ? 'bg-amber-900/20 border-amber-700/50' :
                  'bg-slate-800/50 border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <Target size={16} className={
                      rec.priority === 'high' ? 'text-red-400' :
                      rec.priority === 'medium' ? 'text-amber-400' :
                      'text-slate-400'
                    } />
                    <span className="font-medium text-white">{rec.title}</span>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] uppercase ${
                      rec.priority === 'high' ? 'bg-red-900/50 text-red-300' :
                      rec.priority === 'medium' ? 'bg-amber-900/50 text-amber-300' :
                      'bg-slate-700 text-slate-300'
                    }`}>
                      {rec.priority}
                    </span>
                  </div>
                  
                  {onApplyRecommendation && (
                    <button
                      onClick={() => onApplyRecommendation(rec)}
                      className="px-3 py-1 bg-indigo-600 hover:bg-indigo-500 rounded text-xs text-white"
                    >
                      Apply
                    </button>
                  )}
                </div>
                
                <p className="text-sm text-slate-400 mb-3">{rec.description}</p>
                
                <div className="space-y-2">
                  <div className="text-xs text-slate-500">
                    <span className="font-semibold">Rationale:</span>
                    <ul className="list-disc list-inside ml-2 mt-1">
                      {rec.rationale.map((r, j) => (
                        <li key={j}>{r}</li>
                      ))}
                    </ul>
                  </div>
                  
                  <div className="flex items-center gap-4 text-xs">
                    <div className="flex items-center gap-1 text-emerald-400">
                      <TrendingUp size={12} />
                      <span>+{(rec.expectedImpact.improvement * 100).toFixed(0)}% {rec.expectedImpact.metric}</span>
                    </div>
                    <div className="flex items-center gap-1 text-slate-500">
                      <Database size={12} />
                      <span>{rec.sources.join(', ')}</span>
                    </div>
                  </div>
                </div>
              </div>
            ))}
            
            {recommendations.length === 0 && (
              <div className="text-center py-8 text-slate-500">
                <Lightbulb className="w-12 h-12 mx-auto mb-2 opacity-50" />
                <p>No recommendations at this time</p>
              </div>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* QUALITY TAB */}
        {/* ============================================================ */}
        {activeTab === 'quality' && (
          <div className="p-4 space-y-4">
            {/* Quality Metrics Grid */}
            <div className="grid grid-cols-2 gap-3">
              <QualityMetricCard
                label="Data Completeness"
                value={result.unifiedQuality.dataCompleteness}
                icon={<BarChart2 size={14} />}
              />
              <QualityMetricCard
                label="Relationship Coverage"
                value={result.unifiedQuality.relationshipCoverage}
                icon={<Link2 size={14} />}
              />
              <QualityMetricCard
                label="Mapping Confidence"
                value={result.unifiedQuality.mappingConfidence}
                icon={<Target size={14} />}
              />
              <QualityMetricCard
                label="Overall Score"
                value={result.unifiedQuality.overallScore}
                icon={<Shield size={14} />}
              />
            </div>

            {/* Anomaly Count */}
            {result.unifiedQuality.anomalyCount > 0 && (
              <div className="bg-amber-900/20 border border-amber-700/50 rounded-lg p-3">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="text-amber-400" size={16} />
                  <span className="text-amber-300 font-medium">
                    {result.unifiedQuality.anomalyCount} Anomalies Detected
                  </span>
                </div>
              </div>
            )}

            {/* Recommendations */}
            {result.unifiedQuality.recommendations.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-400 uppercase">Quality Recommendations</h4>
                {result.unifiedQuality.recommendations.map((rec, i) => (
                  <div key={i} className="flex items-start gap-2 text-sm text-slate-300 bg-slate-800/50 rounded p-2">
                    <Lightbulb className="text-amber-400 flex-shrink-0 mt-0.5" size={14} />
                    <span>{rec}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Cross-System Patterns */}
            {result.crossSystemPatterns.anomalies.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-400 uppercase">Detected Anomalies</h4>
                {result.crossSystemPatterns.anomalies.slice(0, 5).map((anomaly, i) => (
                  <div key={i} className={`p-2 rounded border ${
                    anomaly.severity === 'warning' ? 'bg-amber-900/20 border-amber-700/50' : 'bg-slate-800/50 border-slate-700'
                  }`}>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-slate-400">{anomaly.column}</span>
                      <span className={anomaly.severity === 'warning' ? 'text-amber-400' : 'text-slate-500'}>
                        {anomaly.description}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Duplicate Patterns */}
            {result.crossSystemPatterns.duplicatePatterns.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-400 uppercase">Duplicate Column Patterns</h4>
                {result.crossSystemPatterns.duplicatePatterns.slice(0, 5).map((dup, i) => (
                  <div key={i} className="p-2 bg-slate-800/50 rounded border border-slate-700">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-purple-400 font-mono">{dup.pattern}</span>
                      <span className="text-slate-500">found in {dup.tables.length} tables</span>
                    </div>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {dup.columns.slice(0, 5).map(col => (
                        <span key={col} className="px-1.5 py-0.5 bg-slate-700 rounded text-[10px] text-slate-300">
                          {col}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// SUB-COMPONENTS
// ============================================================================

interface InsightSectionProps {
  title: string;
  icon: React.ReactNode;
  insights: UnifiedInsight[];
  severity: string;
  isExpanded: boolean;
  onToggle: () => void;
  onSelectInsight: (insight: UnifiedInsight) => void;
  getSeverityIcon: (severity: string) => React.ReactNode;
  getSeverityBg: (severity: string) => string;
  getSourceBadge: (source: string) => React.ReactNode;
}

const InsightSection: React.FC<InsightSectionProps> = ({
  title,
  icon,
  insights,
  severity,
  isExpanded,
  onToggle,
  onSelectInsight,
  getSeverityIcon,
  getSeverityBg,
  getSourceBadge
}) => (
  <div className="rounded-lg overflow-hidden border border-slate-700">
    <button
      onClick={onToggle}
      className={`w-full flex items-center justify-between p-3 ${getSeverityBg(severity)}`}
    >
      <div className="flex items-center gap-2">
        {icon}
        <span className="font-medium text-white">{title}</span>
        <span className="px-2 py-0.5 bg-slate-700 rounded text-xs text-slate-300">
          {insights.length}
        </span>
      </div>
      {isExpanded ? <ChevronDown size={16} className="text-slate-400" /> : <ChevronRight size={16} className="text-slate-400" />}
    </button>
    
    {isExpanded && (
      <div className="p-3 space-y-2 bg-slate-800/50">
        {insights.map((insight, i) => (
          <div
            key={insight.id}
            onClick={() => onSelectInsight(insight)}
            className="p-3 bg-slate-900/50 rounded-lg cursor-pointer hover:bg-slate-900"
          >
            <div className="flex items-start justify-between mb-1">
              <div className="flex items-start gap-2">
                {getSeverityIcon(insight.severity)}
                <span className="text-sm font-medium text-white">{insight.title}</span>
              </div>
              <div className="flex items-center gap-1">
                {insight.sources.map(source => (
                  <React.Fragment key={source}>
                    {getSourceBadge(source)}
                  </React.Fragment>
                ))}
              </div>
            </div>
            <p className="text-xs text-slate-400 ml-6">{insight.description}</p>
            {insight.suggestedAction && (
              <p className="text-xs text-blue-400 ml-6 mt-1 flex items-center gap-1">
                <Lightbulb size={10} />
                {insight.suggestedAction}
              </p>
            )}
          </div>
        ))}
      </div>
    )}
  </div>
);

const QualityMetricCard: React.FC<{
  label: string;
  value: number;
  icon: React.ReactNode;
}> = ({ label, value, icon }) => (
  <div className="bg-slate-800/50 rounded-lg p-3">
    <div className="flex items-center gap-2 mb-2 text-slate-400">
      {icon}
      <span className="text-xs">{label}</span>
    </div>
    <div className={`text-xl font-bold ${
      value >= 0.8 ? 'text-emerald-400' :
      value >= 0.6 ? 'text-amber-400' :
      'text-red-400'
    }`}>
      {(value * 100).toFixed(0)}%
    </div>
    <div className="w-full bg-slate-700 rounded-full h-1.5 mt-2">
      <div
        className={`h-full rounded-full ${
          value >= 0.8 ? 'bg-emerald-500' :
          value >= 0.6 ? 'bg-amber-500' :
          'bg-red-500'
        }`}
        style={{ width: `${value * 100}%` }}
      />
    </div>
  </div>
);

export default IntegratedInsightsPanel;
