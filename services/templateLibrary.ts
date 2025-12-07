/**
 * Template Library
 * Pre-built transformation templates for common use cases
 */

import { TransformStep } from './pipelineEngine';

export interface TransformTemplate {
  id: string;
  name: string;
  description: string;
  category: TemplateCategory;
  industry?: string[];
  tags: string[];
  transforms: TransformStep[];
  parameters?: TemplateParameter[];
  example?: {
    input: Record<string, any>;
    output: Record<string, any>;
  };
}

export interface TemplateParameter {
  name: string;
  type: 'column' | 'value' | 'expression' | 'columns';
  description: string;
  required: boolean;
  default?: any;
}

export type TemplateCategory = 
  | 'data_cleaning'
  | 'standardization'
  | 'enrichment'
  | 'aggregation'
  | 'industry_specific'
  | 'date_time'
  | 'text_processing'
  | 'numeric'
  | 'deduplication';

export const templateLibrary: TransformTemplate[] = [
  // =====================
  // DATA CLEANING
  // =====================
  {
    id: 'clean-null-values',
    name: 'Handle Null Values',
    description: 'Replace null/empty values with defaults or remove rows',
    category: 'data_cleaning',
    tags: ['null', 'missing', 'clean'],
    transforms: [
      {
        type: 'fillna',
        sourceColumn: '${column}',
        targetColumn: '${column}',
        defaultValue: '${default_value}'
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Column to clean', required: true },
      { name: 'default_value', type: 'value', description: 'Default value for nulls', required: true, default: '0' }
    ],
    example: {
      input: { value: null },
      output: { value: 0 }
    }
  },
  
  {
    id: 'remove-duplicates',
    name: 'Remove Duplicate Rows',
    description: 'Remove duplicate records based on key columns',
    category: 'deduplication',
    tags: ['duplicate', 'unique', 'dedup'],
    transforms: [
      {
        type: 'deduplicate',
        expression: '${key_columns}',
        targetColumn: '_dedup'
      }
    ],
    parameters: [
      { name: 'key_columns', type: 'columns', description: 'Columns to check for duplicates', required: true }
    ]
  },
  
  {
    id: 'trim-whitespace',
    name: 'Trim Whitespace',
    description: 'Remove leading and trailing whitespace from text columns',
    category: 'data_cleaning',
    tags: ['trim', 'whitespace', 'clean'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: '${column}',
        expression: 'TRIM(${column})'
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Column to trim', required: true }
    ]
  },
  
  // =====================
  // STANDARDIZATION
  // =====================
  {
    id: 'standardize-case',
    name: 'Standardize Text Case',
    description: 'Convert text to uppercase, lowercase, or title case',
    category: 'standardization',
    tags: ['case', 'uppercase', 'lowercase', 'text'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: '${column}',
        expression: '${case_function}(${column})'
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Column to transform', required: true },
      { name: 'case_function', type: 'value', description: 'UPPER, LOWER, or INITCAP', required: true, default: 'UPPER' }
    ]
  },
  
  {
    id: 'standardize-date-format',
    name: 'Standardize Date Format',
    description: 'Convert dates to ISO 8601 format (YYYY-MM-DD)',
    category: 'date_time',
    tags: ['date', 'format', 'iso'],
    transforms: [
      {
        type: 'cast',
        sourceColumn: '${column}',
        targetColumn: '${column}',
        targetType: 'DATE'
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Date column to standardize', required: true }
    ]
  },
  
  {
    id: 'normalize-phone',
    name: 'Normalize Phone Numbers',
    description: 'Standardize phone numbers to E.164 format',
    category: 'standardization',
    tags: ['phone', 'normalize', 'format'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: '${column}_normalized',
        expression: "REGEXP_REPLACE(${column}, '[^0-9+]', '')"
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Phone number column', required: true }
    ]
  },
  
  // =====================
  // ENRICHMENT
  // =====================
  {
    id: 'extract-year',
    name: 'Extract Year from Date',
    description: 'Extract year component from a date column',
    category: 'date_time',
    tags: ['date', 'year', 'extract'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: '${column}_year',
        expression: 'YEAR(${column})'
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Date column', required: true }
    ]
  },
  
  {
    id: 'extract-month',
    name: 'Extract Month from Date',
    description: 'Extract month component from a date column',
    category: 'date_time',
    tags: ['date', 'month', 'extract'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: '${column}_month',
        expression: 'MONTH(${column})'
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Date column', required: true }
    ]
  },
  
  {
    id: 'calculate-age',
    name: 'Calculate Age from Date',
    description: 'Calculate age in years from a birth/start date',
    category: 'date_time',
    tags: ['age', 'date', 'calculate'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: 'age_years',
        expression: "DATEDIFF('year', ${column}, CURRENT_DATE)"
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Date column', required: true }
    ]
  },
  
  {
    id: 'add-row-number',
    name: 'Add Row Number',
    description: 'Add sequential row numbers to the dataset',
    category: 'enrichment',
    tags: ['row', 'number', 'sequence'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '',
        targetColumn: 'row_num',
        expression: 'ROW_NUMBER() OVER (ORDER BY ${order_column})'
      }
    ],
    parameters: [
      { name: 'order_column', type: 'column', description: 'Column to order by', required: true }
    ]
  },
  
  // =====================
  // NUMERIC OPERATIONS
  // =====================
  {
    id: 'round-numeric',
    name: 'Round Numeric Values',
    description: 'Round numeric values to specified decimal places',
    category: 'numeric',
    tags: ['round', 'decimal', 'numeric'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: '${column}_rounded',
        expression: 'ROUND(${column}, ${decimals})'
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Numeric column', required: true },
      { name: 'decimals', type: 'value', description: 'Decimal places', required: true, default: '2' }
    ]
  },
  
  {
    id: 'calculate-percentage',
    name: 'Calculate Percentage',
    description: 'Calculate percentage of a value against total',
    category: 'numeric',
    tags: ['percentage', 'calculate', 'ratio'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: '${column}_pct',
        expression: '(${column} / ${total_column}) * 100'
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Value column', required: true },
      { name: 'total_column', type: 'column', description: 'Total column', required: true }
    ]
  },
  
  {
    id: 'normalize-numeric',
    name: 'Normalize to 0-1 Range',
    description: 'Normalize numeric values to 0-1 range (min-max scaling)',
    category: 'numeric',
    tags: ['normalize', 'scale', 'minmax'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: '${column}_normalized',
        expression: '(${column} - MIN(${column}) OVER()) / (MAX(${column}) OVER() - MIN(${column}) OVER())'
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Column to normalize', required: true }
    ]
  },
  
  // =====================
  // TEXT PROCESSING
  // =====================
  {
    id: 'extract-email-domain',
    name: 'Extract Email Domain',
    description: 'Extract domain from email addresses',
    category: 'text_processing',
    tags: ['email', 'domain', 'extract'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: 'email_domain',
        expression: "SPLIT_PART(${column}, '@', 2)"
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Email column', required: true }
    ]
  },
  
  {
    id: 'concat-columns',
    name: 'Concatenate Columns',
    description: 'Combine multiple columns into one',
    category: 'text_processing',
    tags: ['concat', 'combine', 'merge'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '',
        targetColumn: '${target_column}',
        expression: "CONCAT(${column1}, '${separator}', ${column2})"
      }
    ],
    parameters: [
      { name: 'column1', type: 'column', description: 'First column', required: true },
      { name: 'column2', type: 'column', description: 'Second column', required: true },
      { name: 'separator', type: 'value', description: 'Separator', required: false, default: ' ' },
      { name: 'target_column', type: 'value', description: 'Output column name', required: true }
    ]
  },
  
  {
    id: 'split-column',
    name: 'Split Column',
    description: 'Split a column into multiple columns by delimiter',
    category: 'text_processing',
    tags: ['split', 'parse', 'delimiter'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: '${column}_part1',
        expression: "SPLIT_PART(${column}, '${delimiter}', 1)"
      },
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: '${column}_part2',
        expression: "SPLIT_PART(${column}, '${delimiter}', 2)"
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Column to split', required: true },
      { name: 'delimiter', type: 'value', description: 'Delimiter character', required: true, default: ',' }
    ]
  },
  
  // =====================
  // INDUSTRY SPECIFIC - OIL & GAS
  // =====================
  {
    id: 'convert-psi-to-bar',
    name: 'Convert PSI to Bar',
    description: 'Convert pressure from PSI to Bar',
    category: 'industry_specific',
    industry: ['oil_gas', 'manufacturing'],
    tags: ['pressure', 'psi', 'bar', 'convert'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: '${column}_bar',
        expression: '${column} * 0.0689476'
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Pressure column in PSI', required: true }
    ],
    example: {
      input: { pressure_psi: 1000 },
      output: { pressure_psi: 1000, pressure_bar: 68.95 }
    }
  },
  
  {
    id: 'convert-fahrenheit-celsius',
    name: 'Convert Fahrenheit to Celsius',
    description: 'Convert temperature from Fahrenheit to Celsius',
    category: 'industry_specific',
    industry: ['oil_gas', 'manufacturing'],
    tags: ['temperature', 'fahrenheit', 'celsius', 'convert'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: '${column}_celsius',
        expression: '(${column} - 32) * 5 / 9'
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Temperature column in Fahrenheit', required: true }
    ]
  },
  
  {
    id: 'calculate-boe',
    name: 'Calculate Barrels of Oil Equivalent',
    description: 'Convert gas production to BOE',
    category: 'industry_specific',
    industry: ['oil_gas'],
    tags: ['boe', 'oil', 'gas', 'equivalent'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '',
        targetColumn: 'boe',
        expression: '${oil_column} + (${gas_column} / 6)'
      }
    ],
    parameters: [
      { name: 'oil_column', type: 'column', description: 'Oil production (barrels)', required: true },
      { name: 'gas_column', type: 'column', description: 'Gas production (MCF)', required: true }
    ]
  },
  
  {
    id: 'calculate-water-cut',
    name: 'Calculate Water Cut',
    description: 'Calculate water cut percentage from production data',
    category: 'industry_specific',
    industry: ['oil_gas'],
    tags: ['water', 'cut', 'production'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '',
        targetColumn: 'water_cut_pct',
        expression: '(${water_column} / (${oil_column} + ${water_column})) * 100'
      }
    ],
    parameters: [
      { name: 'water_column', type: 'column', description: 'Water production', required: true },
      { name: 'oil_column', type: 'column', description: 'Oil production', required: true }
    ]
  },
  
  // =====================
  // AGGREGATION
  // =====================
  {
    id: 'running-total',
    name: 'Calculate Running Total',
    description: 'Calculate cumulative sum over time',
    category: 'aggregation',
    tags: ['running', 'total', 'cumulative', 'sum'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: '${column}_running_total',
        expression: 'SUM(${column}) OVER (ORDER BY ${order_column} ROWS UNBOUNDED PRECEDING)'
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Value column', required: true },
      { name: 'order_column', type: 'column', description: 'Order by column', required: true }
    ]
  },
  
  {
    id: 'moving-average',
    name: 'Calculate Moving Average',
    description: 'Calculate N-period moving average',
    category: 'aggregation',
    tags: ['moving', 'average', 'rolling'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: '${column}_ma${periods}',
        expression: 'AVG(${column}) OVER (ORDER BY ${order_column} ROWS ${periods} PRECEDING)'
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Value column', required: true },
      { name: 'order_column', type: 'column', description: 'Order by column', required: true },
      { name: 'periods', type: 'value', description: 'Number of periods', required: true, default: '7' }
    ]
  },
  
  {
    id: 'lag-value',
    name: 'Get Previous Row Value',
    description: 'Get value from N rows before',
    category: 'aggregation',
    tags: ['lag', 'previous', 'window'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: '${column}_prev',
        expression: 'LAG(${column}, ${offset}) OVER (ORDER BY ${order_column})'
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Value column', required: true },
      { name: 'order_column', type: 'column', description: 'Order by column', required: true },
      { name: 'offset', type: 'value', description: 'Rows to look back', required: true, default: '1' }
    ]
  },
  
  {
    id: 'percent-change',
    name: 'Calculate Percent Change',
    description: 'Calculate percentage change from previous row',
    category: 'aggregation',
    tags: ['percent', 'change', 'growth'],
    transforms: [
      {
        type: 'derive',
        sourceColumn: '${column}',
        targetColumn: '${column}_pct_change',
        expression: '((${column} - LAG(${column}, 1) OVER (ORDER BY ${order_column})) / LAG(${column}, 1) OVER (ORDER BY ${order_column})) * 100'
      }
    ],
    parameters: [
      { name: 'column', type: 'column', description: 'Value column', required: true },
      { name: 'order_column', type: 'column', description: 'Order by column', required: true }
    ]
  }
];

/**
 * Template Library Service
 */
export class TemplateLibraryService {
  
  /**
   * Get all templates
   */
  getAllTemplates(): TransformTemplate[] {
    return templateLibrary;
  }
  
  /**
   * Get templates by category
   */
  getByCategory(category: TemplateCategory): TransformTemplate[] {
    return templateLibrary.filter(t => t.category === category);
  }
  
  /**
   * Get templates by industry
   */
  getByIndustry(industry: string): TransformTemplate[] {
    return templateLibrary.filter(t => t.industry?.includes(industry));
  }
  
  /**
   * Search templates
   */
  search(query: string): TransformTemplate[] {
    const lowerQuery = query.toLowerCase();
    return templateLibrary.filter(t => 
      t.name.toLowerCase().includes(lowerQuery) ||
      t.description.toLowerCase().includes(lowerQuery) ||
      t.tags.some(tag => tag.includes(lowerQuery))
    );
  }
  
  /**
   * Get template by ID
   */
  getById(id: string): TransformTemplate | undefined {
    return templateLibrary.find(t => t.id === id);
  }
  
  /**
   * Apply template with parameters
   */
  applyTemplate(templateId: string, params: Record<string, any>): TransformStep[] {
    const template = this.getById(templateId);
    if (!template) {
      throw new Error(`Template not found: ${templateId}`);
    }
    
    // Clone transforms and substitute parameters
    return template.transforms.map(transform => {
      const newTransform = { ...transform };
      
      // Replace parameter placeholders
      for (const [key, value] of Object.entries(params)) {
        const placeholder = `\${${key}}`;
        
        if (newTransform.sourceColumn) {
          newTransform.sourceColumn = newTransform.sourceColumn.replace(placeholder, value);
        }
        if (newTransform.targetColumn) {
          newTransform.targetColumn = newTransform.targetColumn.replace(placeholder, value);
        }
        if (newTransform.expression) {
          newTransform.expression = newTransform.expression.replace(new RegExp(`\\$\\{${key}\\}`, 'g'), value);
        }
        if (newTransform.defaultValue !== undefined) {
          newTransform.defaultValue = String(newTransform.defaultValue).replace(placeholder, value);
        }
      }
      
      return newTransform;
    });
  }
  
  /**
   * Get categories with counts
   */
  getCategories(): { category: TemplateCategory; count: number; label: string }[] {
    const categoryLabels: Record<TemplateCategory, string> = {
      'data_cleaning': 'Data Cleaning',
      'standardization': 'Standardization',
      'enrichment': 'Enrichment',
      'aggregation': 'Aggregation',
      'industry_specific': 'Industry Specific',
      'date_time': 'Date & Time',
      'text_processing': 'Text Processing',
      'numeric': 'Numeric Operations',
      'deduplication': 'Deduplication'
    };
    
    const counts = new Map<TemplateCategory, number>();
    
    for (const template of templateLibrary) {
      counts.set(template.category, (counts.get(template.category) || 0) + 1);
    }
    
    return Array.from(counts.entries()).map(([category, count]) => ({
      category,
      count,
      label: categoryLabels[category]
    }));
  }
}

// Export singleton
export const templateLibraryService = new TemplateLibraryService();
