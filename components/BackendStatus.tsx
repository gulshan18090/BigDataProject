/**
 * Backend Status Indicator
 * 
 * Shows whether the Spark/Kafka backend is available for heavy processing.
 * When connected, large datasets are processed on the backend instead of browser.
 */

import React, { useEffect, useState } from 'react';
import { Server, Wifi, WifiOff, Cpu, Database, Loader2 } from 'lucide-react';
import { checkBackendHealth, BackendHealth, backendConfig } from '../services/backendService';

interface BackendStatusProps {
  onStatusChange?: (isConnected: boolean) => void;
}

export const BackendStatus: React.FC<BackendStatusProps> = ({ onStatusChange }) => {
  const [health, setHealth] = useState<BackendHealth | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [showDetails, setShowDetails] = useState(false);

  const checkHealth = async () => {
    setIsChecking(true);
    try {
      const result = await checkBackendHealth();
      setHealth(result);
      onStatusChange?.(result.status === 'healthy');
    } catch (error) {
      setHealth({ status: 'offline', kafka_connected: false, timestamp: new Date().toISOString() });
      onStatusChange?.(false);
    } finally {
      setIsChecking(false);
    }
  };

  useEffect(() => {
    checkHealth();
    // Check every 30 seconds
    const interval = setInterval(checkHealth, 30000);
    return () => clearInterval(interval);
  }, []);

  const getStatusColor = () => {
    if (!health) return 'text-gray-500';
    switch (health.status) {
      case 'healthy': return 'text-green-400';
      case 'degraded': return 'text-yellow-400';
      case 'offline': return 'text-red-400';
    }
  };

  const getStatusIcon = () => {
    if (isChecking) return <Loader2 className="animate-spin" size={14} />;
    if (!health || health.status === 'offline') return <WifiOff size={14} />;
    return <Wifi size={14} />;
  };

  return (
    <div className="relative">
      <button
        onClick={() => setShowDetails(!showDetails)}
        className={`flex items-center gap-1.5 px-2 py-1 rounded text-xs ${getStatusColor()} hover:bg-gray-800 transition-colors`}
        title="Backend Status - Click for details"
      >
        {getStatusIcon()}
        <span className="hidden sm:inline">
          {health?.status === 'healthy' ? 'Spark Connected' : 'Local Mode'}
        </span>
      </button>

      {showDetails && (
        <div className="absolute top-full right-0 mt-2 w-72 bg-gray-800 border border-gray-700 rounded-lg shadow-xl z-50 p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Server size={16} />
              Backend Status
            </h3>
            <button
              onClick={checkHealth}
              disabled={isChecking}
              className="text-xs text-blue-400 hover:text-blue-300"
            >
              {isChecking ? 'Checking...' : 'Refresh'}
            </button>
          </div>

          <div className="space-y-3">
            {/* Status */}
            <div className="flex items-center justify-between">
              <span className="text-xs text-gray-400">Status</span>
              <span className={`text-xs font-medium ${getStatusColor()}`}>
                {health?.status?.toUpperCase() || 'UNKNOWN'}
              </span>
            </div>

            {/* Kafka */}
            <div className="flex items-center justify-between">
              <span className="text-xs text-gray-400 flex items-center gap-1">
                <Database size={12} /> Kafka
              </span>
              <span className={`text-xs ${health?.kafka_connected ? 'text-green-400' : 'text-red-400'}`}>
                {health?.kafka_connected ? 'Connected' : 'Disconnected'}
              </span>
            </div>

            {/* DuckDB */}
            <div className="flex items-center justify-between">
              <span className="text-xs text-gray-400 flex items-center gap-1">
                <Cpu size={12} /> DuckDB
              </span>
              <span className={`text-xs ${health?.duckdb_available ? 'text-green-400' : 'text-gray-500'}`}>
                {health?.duckdb_available ? 'Available' : 'Not Installed'}
              </span>
            </div>

            {/* API Endpoint */}
            <div className="flex items-center justify-between">
              <span className="text-xs text-gray-400">API</span>
              <span className="text-xs text-gray-300 font-mono">
                {backendConfig.INGESTION_API}
              </span>
            </div>

            {/* Processing Mode */}
            <div className="mt-3 pt-3 border-t border-gray-700">
              <div className="flex items-center gap-2 text-xs">
                <Cpu size={14} className={health?.status === 'healthy' ? 'text-green-400' : 'text-yellow-400'} />
                <span className="text-gray-300">
                  {health?.status === 'healthy' 
                    ? 'Heavy processing → Spark cluster'
                    : 'Processing in browser (limited)'
                  }
                </span>
              </div>
            </div>

            {/* Instructions */}
            {health?.status !== 'healthy' && (
              <div className="mt-3 p-2 bg-gray-900 rounded text-xs text-gray-400">
                <p className="font-semibold text-yellow-400 mb-1">To enable Spark:</p>
                <code className="text-[10px] block">
                  cd platform && docker-compose up -d
                </code>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
