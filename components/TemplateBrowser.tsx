import React, { useState, useMemo } from 'react';
import { templateLibraryService, TransformTemplate, TemplateCategory } from '../services/templateLibrary';

interface TemplateBrowserProps {
  onSelectTemplate: (template: TransformTemplate, params: Record<string, any>) => void;
  availableColumns: string[];
  onClose?: () => void;
}

export const TemplateBrowser: React.FC<TemplateBrowserProps> = ({ 
  onSelectTemplate, 
  availableColumns,
  onClose 
}) => {
  const [selectedCategory, setSelectedCategory] = useState<TemplateCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState<TransformTemplate | null>(null);
  const [params, setParams] = useState<Record<string, any>>({});
  
  const categories = templateLibraryService.getCategories();
  
  const filteredTemplates = useMemo(() => {
    let templates = selectedCategory === 'all' 
      ? templateLibraryService.getAllTemplates()
      : templateLibraryService.getByCategory(selectedCategory);
    
    if (searchQuery.trim()) {
      templates = templateLibraryService.search(searchQuery);
      if (selectedCategory !== 'all') {
        templates = templates.filter(t => t.category === selectedCategory);
      }
    }
    
    return templates;
  }, [selectedCategory, searchQuery]);
  
  const handleSelectTemplate = (template: TransformTemplate) => {
    setSelectedTemplate(template);
    // Initialize params with defaults
    const initialParams: Record<string, any> = {};
    template.parameters?.forEach(p => {
      initialParams[p.name] = p.default || '';
    });
    setParams(initialParams);
  };
  
  const handleApply = () => {
    if (selectedTemplate) {
      onSelectTemplate(selectedTemplate, params);
      setSelectedTemplate(null);
      setParams({});
    }
  };
  
  const getCategoryIcon = (category: string) => {
    const icons: Record<string, string> = {
      'data_cleaning': '🧹',
      'standardization': '📏',
      'enrichment': '✨',
      'aggregation': '📊',
      'industry_specific': '🏭',
      'date_time': '📅',
      'text_processing': '📝',
      'numeric': '🔢',
      'deduplication': '🔄'
    };
    return icons[category] || '📦';
  };
  
  return (
    <div className="bg-slate-900 rounded-xl border border-slate-700 overflow-hidden">
      {/* Header */}
      <div className="px-6 py-4 bg-slate-800 border-b border-slate-700 flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            📚 Transform Templates
          </h2>
          <p className="text-slate-400 text-sm mt-1">
            Pre-built transformations for common use cases
          </p>
        </div>
        {onClose && (
          <button onClick={onClose} className="text-slate-400 hover:text-white text-xl">×</button>
        )}
      </div>
      
      <div className="flex h-[500px]">
        {/* Sidebar - Categories */}
        <div className="w-56 bg-slate-800/50 border-r border-slate-700 p-4 space-y-2 overflow-y-auto">
          {/* Search */}
          <div className="relative mb-4">
            <input
              type="text"
              placeholder="Search templates..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full px-3 py-2 bg-slate-700 border border-slate-600 rounded-lg text-white text-sm placeholder-slate-400 focus:outline-none focus:border-indigo-500"
            />
            <span className="absolute right-3 top-2.5 text-slate-400">🔍</span>
          </div>
          
          {/* All category */}
          <button
            onClick={() => setSelectedCategory('all')}
            className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
              selectedCategory === 'all'
                ? 'bg-indigo-500 text-white'
                : 'text-slate-300 hover:bg-slate-700'
            }`}
          >
            📁 All Templates ({templateLibraryService.getAllTemplates().length})
          </button>
          
          {/* Category list */}
          {categories.map(cat => (
            <button
              key={cat.category}
              onClick={() => setSelectedCategory(cat.category)}
              className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
                selectedCategory === cat.category
                  ? 'bg-indigo-500 text-white'
                  : 'text-slate-300 hover:bg-slate-700'
              }`}
            >
              {getCategoryIcon(cat.category)} {cat.label} ({cat.count})
            </button>
          ))}
        </div>
        
        {/* Template List */}
        <div className="flex-1 overflow-y-auto p-4">
          {selectedTemplate ? (
            // Template Detail View
            <div className="space-y-4">
              <button
                onClick={() => setSelectedTemplate(null)}
                className="text-slate-400 hover:text-white text-sm flex items-center gap-1"
              >
                ← Back to templates
              </button>
              
              <div className="bg-slate-800 rounded-lg p-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-white font-bold text-lg">{selectedTemplate.name}</h3>
                    <p className="text-slate-400 text-sm mt-1">{selectedTemplate.description}</p>
                  </div>
                  <span className="px-2 py-1 bg-slate-700 rounded text-xs text-slate-300">
                    {getCategoryIcon(selectedTemplate.category)} {selectedTemplate.category.replace('_', ' ')}
                  </span>
                </div>
                
                {/* Tags */}
                <div className="flex flex-wrap gap-1 mt-3">
                  {selectedTemplate.tags.map(tag => (
                    <span key={tag} className="px-2 py-0.5 bg-slate-700 rounded-full text-xs text-slate-400">
                      #{tag}
                    </span>
                  ))}
                </div>
              </div>
              
              {/* Parameters */}
              {selectedTemplate.parameters && selectedTemplate.parameters.length > 0 && (
                <div className="bg-slate-800 rounded-lg p-4">
                  <h4 className="text-white font-medium mb-3">Parameters</h4>
                  <div className="space-y-3">
                    {selectedTemplate.parameters.map(param => (
                      <div key={param.name}>
                        <label className="text-slate-300 text-sm block mb-1">
                          {param.name}
                          {param.required && <span className="text-red-400 ml-1">*</span>}
                        </label>
                        <p className="text-slate-500 text-xs mb-1">{param.description}</p>
                        
                        {param.type === 'column' || param.type === 'columns' ? (
                          <select
                            value={params[param.name] || ''}
                            onChange={(e) => setParams({ ...params, [param.name]: e.target.value })}
                            className="w-full px-3 py-2 bg-slate-700 border border-slate-600 rounded text-white text-sm focus:outline-none focus:border-indigo-500"
                          >
                            <option value="">Select column...</option>
                            {availableColumns.map(col => (
                              <option key={col} value={col}>{col}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={params[param.name] || ''}
                            onChange={(e) => setParams({ ...params, [param.name]: e.target.value })}
                            placeholder={param.default?.toString() || ''}
                            className="w-full px-3 py-2 bg-slate-700 border border-slate-600 rounded text-white text-sm focus:outline-none focus:border-indigo-500"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              
              {/* Example */}
              {selectedTemplate.example && (
                <div className="bg-slate-800 rounded-lg p-4">
                  <h4 className="text-white font-medium mb-2">Example</h4>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <div className="text-slate-400 text-xs mb-1">Input</div>
                      <pre className="bg-slate-700 p-2 rounded text-xs text-slate-300 overflow-auto">
                        {JSON.stringify(selectedTemplate.example.input, null, 2)}
                      </pre>
                    </div>
                    <div>
                      <div className="text-slate-400 text-xs mb-1">Output</div>
                      <pre className="bg-slate-700 p-2 rounded text-xs text-green-400 overflow-auto">
                        {JSON.stringify(selectedTemplate.example.output, null, 2)}
                      </pre>
                    </div>
                  </div>
                </div>
              )}
              
              {/* Apply Button */}
              <button
                onClick={handleApply}
                disabled={selectedTemplate.parameters?.some(p => p.required && !params[p.name])}
                className="w-full py-3 bg-indigo-500 text-white rounded-lg font-medium hover:bg-indigo-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Apply Template
              </button>
            </div>
          ) : (
            // Template Grid
            <div className="grid grid-cols-2 gap-3">
              {filteredTemplates.map(template => (
                <button
                  key={template.id}
                  onClick={() => handleSelectTemplate(template)}
                  className="text-left p-4 bg-slate-800 rounded-lg border border-slate-700 hover:border-indigo-500 transition-all group"
                >
                  <div className="flex items-start justify-between">
                    <span className="text-2xl">{getCategoryIcon(template.category)}</span>
                    {template.industry && (
                      <span className="text-xs text-slate-500">
                        {template.industry.join(', ')}
                      </span>
                    )}
                  </div>
                  <h3 className="text-white font-medium mt-2 group-hover:text-indigo-400 transition-colors">
                    {template.name}
                  </h3>
                  <p className="text-slate-400 text-sm mt-1 line-clamp-2">
                    {template.description}
                  </p>
                  <div className="flex flex-wrap gap-1 mt-2">
                    {template.tags.slice(0, 3).map(tag => (
                      <span key={tag} className="px-1.5 py-0.5 bg-slate-700 rounded text-xs text-slate-400">
                        {tag}
                      </span>
                    ))}
                  </div>
                </button>
              ))}
              
              {filteredTemplates.length === 0 && (
                <div className="col-span-2 text-center py-12 text-slate-400">
                  No templates found matching your search.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default TemplateBrowser;
