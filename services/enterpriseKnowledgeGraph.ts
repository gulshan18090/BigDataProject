/**
 * Enterprise Knowledge Graph Service
 * 
 * Enterprise-level knowledge graph similar to Cognite Data Fusion, Palantir Foundry
 * 
 * Features:
 * 1. Asset Hierarchy Detection (Field → Platform → Well → Zone → Sensor)
 * 2. Rich Relationship Types with Cardinality (CONTAINS, JOINS_ON, CORRELATES, etc.)
 * 3. Time Series Intelligence (frequency, gaps, seasonality)
 * 4. Data Lineage Tracking (source → transform → output)
 * 5. Domain Ontology Mapping (OSDU, PPDM compatible)
 * 6. Quality Scoring at Asset Level
 */

import { TableDef, ColumnDef, DataType } from '../types';
import { TableMetadata, ColumnMetadata } from './metadataService';

// ============================================================================
// ENHANCED TYPES - ENTERPRISE GRAPH MODEL
// ============================================================================

/**
 * Asset types in Oil & Gas hierarchy
 */
export type AssetType = 
  | 'company'
  | 'field' 
  | 'platform' 
  | 'asset' 
  | 'asset_detail' 
  | 'completion'
  | 'zone'
  | 'sensor'
  | 'reservoir'
  | 'unknown';

/**
 * Node types in the knowledge graph
 */
export type NodeType = 
  | 'asset'      // Physical/logical asset in hierarchy
  | 'table'      // Data table
  | 'column'     // Column within table
  | 'timeseries' // Time series data point
  | 'document'   // Related document/report
  | 'metric'     // Calculated metric/KPI
  | 'concept';   // Domain concept (oil_volume, gas_volume, kh, skin, wct, ...)

/**
 * Relationship types between nodes
 */
export type RelationshipType =
  | 'CONTAINS'       // Parent CONTAINS Child (hierarchy)
  | 'BELONGS_TO'     // Child BELONGS_TO Parent
  | 'PRODUCES'       // Asset PRODUCES measurement
  | 'MEASURES'       // Sensor MEASURES Property
  | 'FEEDS_INTO'     // Table A FEEDS_INTO Table B
  | 'CORRELATES'     // Column A CORRELATES with Column B
  | 'JOINS_ON'       // Table A JOINS_ON Table B via key
  | 'DERIVED_FROM'   // Column X DERIVED_FROM Column Y
  | 'SAME_AS'        // Column A SAME_AS Column B (alias/duplicate)
  | 'REFERENCES'     // FK relationship
  | 'TEMPORAL_LINK'  // Time-based relationship
  | 'SPATIAL_LINK'   // Location-based relationship
  | 'HAS_CONCEPT';   // Column HAS_CONCEPT Concept

/**
 * Cardinality of relationships
 */
export type Cardinality = '1:1' | '1:N' | 'N:1' | 'N:M';

/**
 * Domain ontology classes (OSDU/PPDM compatible)
 */
export type OntologyClass =
  | 'world:Country'
  | 'world:Indicator'
  | 'world:Observation'
  | 'world:Population'
  | 'world:Economy'
  | 'world:Education'
  | 'world:Energy'
  | 'unknown';

// ============================================================================
// ENHANCED NODE MODEL
// ============================================================================

export interface EnhancedGraphNode {
  id: string;
  name: string;
  displayName: string;
  type: NodeType;
  
  // Asset hierarchy
  assetType?: AssetType;
  parentId?: string;
  childIds: string[];
  hierarchyLevel: number;  // 0 = root, 1, 2, 3...
  hierarchyPath: string[]; // ['Region A', 'Platform B', 'Asset C']
  
  // Domain metadata
  ontologyClass?: OntologyClass;
  tableOntology?: TableOntology;
  tableGrain?: TableGrain;
  description?: string;
  units?: string;
  validRange?: { min: number; max: number };
  businessGlossaryTerm?: string;
  conceptId?: string; // Linked domain concept node id
  conceptName?: string;
  statistics?: {
    min?: number;
    max?: number;
    mean?: number;
    std?: number;
    distinctCount?: number;
    nullPercentage?: number;
  };
  
  // Sample values
  sampleValues?: any[];
  
  // UI state
  position?: { x: number; y: number };
  isExpanded?: boolean;
  isVisible?: boolean;
}

// ============================================================================
// TABLE ONTOLOGY MODEL
// ============================================================================

export type TableOntology =
  | 'ProductionLevel'
  | 'AllocationLevel'
  | 'TestLevel'
  | 'PTALevel'
  | 'EventLevel'
  | 'ReservoirPropertyLevel'
  | 'Dimension'
  | 'Other';

export type TableGrain =
  | 'Daily'
  | 'Monthly'
  | 'Event'
  | 'Test'
  | 'Static'
  | 'Unknown';

// ============================================================================
// DOMAIN CONCEPT MODEL
// ============================================================================

export type ConceptFamily =
  | 'volume'
  | 'rate'
  | 'ratio'
  | 'production_rate'
  | 'allocation_factor'
  | 'temperature'
  | 'control_setting'
  | 'uptime'
  | 'pressure'
  | 'reservoir_property'
  | 'pvt_property'
  | 'classification'
  | 'event'
  | 'test_metadata'
  | 'permeability'
  | 'skin'
  | 'watercut'
  | 'time'
  | 'identifier'
  | 'other';

export interface DomainConcept {
  id: string;              // concept:oil_volume
  name: string;            // Oil Volume
  canonicalColumn: string; // qoil_stbd
  family: ConceptFamily;
  description: string;
  defaultUnit?: string;    // stb, m3, psia, etc.
  synonyms: string[];      // column-name style synonyms
}

// Initial concept catalog for O&G based on masked CSVs
export const CORE_CONCEPTS: DomainConcept[] = [
  {
    id: 'concept:well_identifier',
    name: 'Well Identifier',
    canonicalColumn: 'well_name',
    family: 'identifier',
    description: 'Unique well name or code identifying a well.',
    synonyms: ['well', 'well_name', 'uwi', 'api', 'wellid', 'well_id', 'dim_well_name']
  },
  {
    id: 'concept:platform_name',
    name: 'Platform Name',
    canonicalColumn: 'platform_name',
    family: 'identifier',
    description: 'Production facility or platform name.',
    synonyms: ['platform_name', 'facility_name', 'installation_name']
  },
  {
    id: 'concept:geological_horizon',
    name: 'Geological Horizon',
    canonicalColumn: 'geological_horizon',
    family: 'identifier',
    description: 'Stratigraphic horizon or minor formation name.',
    synonyms: ['geological_horizon', 'formation', 'zone', 'reservoir', 'layer', 'horizon']
  },
  {
    id: 'concept:entity_type',
    name: 'Well Type',
    canonicalColumn: 'well_type',
    family: 'identifier',
    description: 'Well type classification (e.g. producer, injector).',
    synonyms: ['well_type', 'producer_injector_flag', 'well_class']
  },
  {
    id: 'concept:date',
    name: 'Date',
    canonicalColumn: 'date_stamp',
    family: 'time',
    description: 'Calendar date for the record or event.',
    synonyms: ['date', 'date_stamp', 'dt', 'timestamp', 'time', 'period']
  },
  {
    id: 'concept:actual_oil_rate',
    name: 'Actual Oil Rate',
    canonicalColumn: 'actual_oil_rate_m3',
    family: 'production_rate',
    description: 'Measured oil production rate for the period.',
    defaultUnit: 'm3/d',
    synonyms: ['actual_oil_rate_m3', 'oil_rate', 'qoil', 'q_oil']
  },
  {
    id: 'concept:actual_water_rate',
    name: 'Actual Water Rate',
    canonicalColumn: 'actual_water_rate_m3',
    family: 'production_rate',
    description: 'Measured water production rate for the period.',
    defaultUnit: 'm3/d',
    synonyms: ['actual_water_rate_m3', 'water_rate', 'qwater', 'q_wat']
  },
  {
    id: 'concept:actual_gas_rate',
    name: 'Actual Gas Rate',
    canonicalColumn: 'actual_gas_rate_m3',
    family: 'production_rate',
    description: 'Measured gas production rate for the period.',
    defaultUnit: 'm3/d',
    synonyms: ['actual_gas_rate_m3', 'gas_rate', 'qgas', 'q_gas']
  },
  {
    id: 'concept:actual_condensate_rate',
    name: 'Actual Condensate Rate',
    canonicalColumn: 'actual_condensate_rate_m3',
    family: 'production_rate',
    description: 'Measured condensate rate for the period.',
    defaultUnit: 'm3/d',
    synonyms: ['actual_condensate_rate_m3', 'condensate_rate']
  },
  {
    id: 'concept:actual_gas_lift_rate',
    name: 'Actual Gas Lift Rate',
    canonicalColumn: 'actual_gas_lift_rate_m3',
    family: 'production_rate',
    description: 'Injected gas lift rate.',
    defaultUnit: 'm3/d',
    synonyms: ['actual_gas_lift_rate_m3', 'gas_lift_rate']
  },
  {
    id: 'concept:theoretical_oil_rate',
    name: 'Theoretical Oil Rate',
    canonicalColumn: 'theoretical_oil_rate_m3',
    family: 'production_rate',
    description: 'Modelled or theoretical oil rate.',
    defaultUnit: 'm3/d',
    synonyms: ['theoretical_oil_rate_m3', 'oil_rate_theoretical']
  },
  {
    id: 'concept:theoretical_water_rate',
    name: 'Theoretical Water Rate',
    canonicalColumn: 'theoretical_water_rate_m3',
    family: 'production_rate',
    description: 'Modelled or theoretical water rate.',
    defaultUnit: 'm3/d',
    synonyms: ['theoretical_water_rate_m3', 'water_rate_theoretical']
  },
  {
    id: 'concept:theoretical_gas_rate',
    name: 'Theoretical Gas Rate',
    canonicalColumn: 'theoretical_gas_rate_m3',
    family: 'production_rate',
    description: 'Modelled or theoretical gas rate.',
    defaultUnit: 'm3/d',
    synonyms: ['theoretical_gas_rate_m3', 'gas_rate_theoretical']
  },
  {
    id: 'concept:theoretical_condensate_rate',
    name: 'Theoretical Condensate Rate',
    canonicalColumn: 'theoretical_condensate_rate_m3',
    family: 'production_rate',
    description: 'Modelled or theoretical condensate rate.',
    defaultUnit: 'm3/d',
    synonyms: ['theoretical_condensate_rate_m3', 'condensate_rate_theoretical']
  },
  {
    id: 'concept:downhole_pressure',
    name: 'Downhole Pressure',
    canonicalColumn: 'downhole_pressure_barg',
    family: 'pressure',
    description: 'Downhole pressure at the gauge depth.',
    defaultUnit: 'barg',
    synonyms: ['downhole_pressure_barg', 'bhp_barg', 'sbhp_barg']
  },
  {
    id: 'concept:wellhead_pressure',
    name: 'Wellhead Pressure',
    canonicalColumn: 'wellhead_pressure_barg',
    family: 'pressure',
    description: 'Wellhead pressure.',
    defaultUnit: 'barg',
    synonyms: ['wellhead_pressure_barg', 'whp_barg']
  },
  {
    id: 'concept:gauge_pressure',
    name: 'Gauge Pressure',
    canonicalColumn: 'gauge_pressure_barg',
    family: 'pressure',
    description: 'Gauge pressure measurement.',
    defaultUnit: 'barg',
    synonyms: ['gauge_pressure_barg', 'pressure_gauge']
  },
  {
    id: 'concept:downhole_temperature',
    name: 'Downhole Temperature',
    canonicalColumn: 'downhole_temp_celsius',
    family: 'temperature',
    description: 'Downhole temperature.',
    defaultUnit: 'celsius',
    synonyms: ['downhole_temp_celsius', 'bh_temp_c']
  },
  {
    id: 'concept:wellhead_temperature',
    name: 'Wellhead Temperature',
    canonicalColumn: 'wellhead_temp_celsius',
    family: 'temperature',
    description: 'Wellhead temperature.',
    defaultUnit: 'celsius',
    synonyms: ['wellhead_temp_celsius', 'wh_temp_c']
  },
  {
    id: 'concept:uptime_hours',
    name: 'Uptime Hours',
    canonicalColumn: 'uptime_hours',
    family: 'uptime',
    description: 'Number of hours the well was producing in the period.',
    defaultUnit: 'hours',
    synonyms: ['uptime_hours', 'onstream_hours', 'runtime_hours']
  },
  {
    id: 'concept:choke_opening_pct',
    name: 'Choke Opening Percentage',
    canonicalColumn: 'choke_opening_pct',
    family: 'control_setting',
    description: 'Choke opening setting in percent.',
    defaultUnit: '%',
    synonyms: ['choke_opening_pct', 'choke_pct', 'choke_opening']
  },
  {
    id: 'concept:mkw_factor',
    name: 'MKw Allocation Factor',
    canonicalColumn: 'mkw',
    family: 'allocation_factor',
    description: 'Major key well allocation factor.',
    defaultUnit: '-',
    synonyms: ['mkw']
  },
  {
    id: 'concept:mke_factor',
    name: 'MKe Allocation Factor',
    canonicalColumn: 'mke',
    family: 'allocation_factor',
    description: 'Major key equivalent allocation factor.',
    defaultUnit: '-',
    synonyms: ['mke']
  },
  {
    id: 'concept:mkw_sector_factor',
    name: 'MKw Sector Allocation Factor',
    canonicalColumn: 'mkw_Sector_01',
    family: 'allocation_factor',
    description: 'Sector-level MKw allocation factor.',
    defaultUnit: '-',
    synonyms: ['mkw_sector_01', 'mkw_sector_02', 'mkw_sector']
  },
  {
    id: 'concept:mke_sector_factor',
    name: 'MKe Sector Allocation Factor',
    canonicalColumn: 'mke_Sector_01',
    family: 'allocation_factor',
    description: 'Sector-level MKe allocation factor.',
    defaultUnit: '-',
    synonyms: ['mke_sector_01', 'mke_sector_02', 'mke_sector']
  },
  {
    id: 'concept:watercut',
    name: 'Watercut',
    canonicalColumn: 'wc_pct',
    family: 'watercut',
    description: 'Watercut percentage (water fraction in produced liquids).',
    defaultUnit: '%',
    synonyms: ['wc', 'watercut', 'wcut', 'water_cut', 'water_frac']
  },
  {
    id: 'concept:kh',
    name: 'Permeability-Thickness (kh)',
    canonicalColumn: 'kh_mdft',
    family: 'permeability',
    description: 'Reservoir permeability-thickness product from PTA.',
    defaultUnit: 'md.ft',
    synonyms: ['kh', 'perm_thick', 'k_h', 'kh_mdft']
  },
  {
    id: 'concept:skin',
    name: 'Skin',
    canonicalColumn: 'skin',
    family: 'skin',
    description: 'Skin factor from PTA or well test.',
    synonyms: ['skin', 's_factor', 'skin_factor']
  },
  {
    id: 'concept:pressure_generic',
    name: 'Generic Pressure',
    canonicalColumn: 'pressure',
    family: 'pressure',
    description: 'Generic pressure measurement when specific context is unknown.',
    defaultUnit: 'barg',
    synonyms: ['pressure', 'p', 'p_wf', 'pwf', 'sbhp_psia']
  },
  {
    id: 'concept:porosity',
    name: 'Porosity',
    canonicalColumn: 'avg_porosity_reservoir_by_md',
    family: 'reservoir_property',
    description: 'Reservoir rock porosity (fraction of pore volume).',
    defaultUnit: '-',
    synonyms: ['avg_porosity_rock_by_md', 'avg_porosity_reservoir_by_md', 'avg_porosity_payzone_by_md', 'avg_porosity_rock_by_tst', 'avg_porosity_reservoir_by_tst', 'avg_porosity_payzone_by_tst', 'avg_porosity_rock_by_tvdss', 'avg_porosity_reservoir_by_tvdss', 'avg_porosity_payzone_by_tvdss']
  },
  {
    id: 'concept:water_saturation',
    name: 'Water Saturation',
    canonicalColumn: 'avg_sw_reservoir_by_md',
    family: 'reservoir_property',
    description: 'Water saturation in the reservoir rock.',
    defaultUnit: '-',
    synonyms: ['avg_sw_rock_by_md', 'avg_sw_reservoir_by_md', 'avg_sw_payzone_by_md', 'avg_sw_rock_by_tst', 'avg_sw_reservoir_by_tst', 'avg_sw_payzone_by_tst', 'avg_sw_rock_by_tvdss', 'avg_sw_reservoir_by_tvdss', 'avg_sw_payzone_by_tvdss']
  },
  {
    id: 'concept:permeability_reservoir',
    name: 'Permeability',
    canonicalColumn: 'avg_log_perm_reservoir_by_md',
    family: 'reservoir_property',
    description: 'Reservoir permeability (often in md, log-transformed).',
    defaultUnit: 'md',
    synonyms: ['avg_log_perm_rock_by_md', 'avg_log_perm_reservoir_by_md', 'avg_log_perm_payzone_by_md', 'avg_log_perm_rock_by_tst', 'avg_log_perm_reservoir_by_tst', 'avg_log_perm_payzone_by_tst', 'avg_log_perm_rock_by_tvdss', 'avg_log_perm_reservoir_by_tvdss', 'avg_log_perm_payzone_by_tvdss', 'avg_cubed_log_perm_rock_by_md', 'avg_cubed_log_perm_reservoir_by_md', 'avg_cubed_log_perm_payzone_by_md', 'avg_cubed_log_perm_rock_by_tst', 'avg_cubed_log_perm_reservoir_by_tst', 'avg_cubed_log_perm_payzone_by_tst', 'avg_cubed_log_perm_rock_by_tvdss', 'avg_cubed_log_perm_reservoir_by_tvdss', 'avg_cubed_log_perm_payzone_by_tvdss', 'permeability_md']
  },
  {
    id: 'concept:vshale',
    name: 'Vshale',
    canonicalColumn: 'avg_vshale_reservoir_by_md',
    family: 'reservoir_property',
    description: 'Volume fraction of shale in the rock.',
    defaultUnit: '-',
    synonyms: ['avg_vshale_rock_by_md', 'avg_vshale_reservoir_by_md', 'avg_vshale_payzone_by_md', 'avg_vshale_rock_by_tst', 'avg_vshale_reservoir_by_tst', 'avg_vshale_payzone_by_tst', 'avg_vshale_rock_by_tvdss', 'avg_vshale_reservoir_by_tvdss', 'avg_vshale_payzone_by_tvdss']
  },
  {
    id: 'concept:gross_thickness',
    name: 'Gross Thickness',
    canonicalColumn: 'gross_thickness_reservoir_by_md',
    family: 'reservoir_property',
    description: 'Gross reservoir thickness.',
    defaultUnit: 'm',
    synonyms: ['gross_thickness_rock_by_md', 'gross_thickness_reservoir_by_md', 'gross_thickness_payzone_by_md', 'gross_thickness_rock_by_tst', 'gross_thickness_reservoir_by_tst', 'gross_thickness_payzone_by_tst', 'gross_thickness_rock_by_tvdss', 'gross_thickness_reservoir_by_tvdss', 'gross_thickness_payzone_by_tvdss', 'gross_thickness_rock_by_tvt', 'gross_thickness_reservoir_by_tvt', 'gross_thickness_payzone_by_tvt']
  },
  {
    id: 'concept:net_to_gross',
    name: 'Net-to-Gross Ratio',
    canonicalColumn: 'ntg_ratio_reservoir_by_md',
    family: 'reservoir_property',
    description: 'Net-to-gross thickness ratio.',
    defaultUnit: '-',
    synonyms: ['ntg_ratio_alt_rock_by_md', 'ntg_ratio_alt_reservoir_by_md', 'ntg_ratio_alt_payzone_by_md', 'ntg_ratio_alt_rock_by_tst', 'ntg_ratio_alt_reservoir_by_tst', 'ntg_ratio_alt_payzone_by_tst', 'ntg_ratio_alt_rock_by_tvdss', 'ntg_ratio_alt_reservoir_by_tvdss', 'ntg_ratio_alt_payzone_by_tvdss', 'ntg_ratio_alt_rock_by_tvt', 'ntg_ratio_alt_reservoir_by_tvt', 'ntg_ratio_alt_payzone_by_tvt', 'ntg_ratio_rock_by_md', 'ntg_ratio_reservoir_by_md', 'ntg_ratio_payzone_by_md', 'ntg_ratio_rock_by_tst', 'ntg_ratio_reservoir_by_tst', 'ntg_ratio_payzone_by_tst', 'ntg_ratio_rock_by_tvdss', 'ntg_ratio_reservoir_by_tvdss', 'ntg_ratio_payzone_by_tvdss', 'ntg_ratio_rock_by_tvt', 'ntg_ratio_reservoir_by_tvt', 'ntg_ratio_payzone_by_tvt']
  },
  {
    id: 'concept:net_thickness',
    name: 'Net Thickness',
    canonicalColumn: 'net_thickness_reservoir_by_md',
    family: 'reservoir_property',
    description: 'Net (pay) thickness.',
    defaultUnit: 'm',
    synonyms: ['net_thickness_rock_by_md', 'net_thickness_reservoir_by_md', 'net_thickness_payzone_by_md', 'net_thickness_rock_by_tst', 'net_thickness_reservoir_by_tst', 'net_thickness_payzone_by_tst', 'net_thickness_rock_by_tvdss', 'net_thickness_reservoir_by_tvdss', 'net_thickness_payzone_by_tvdss', 'net_thickness_rock_by_tvt', 'net_thickness_reservoir_by_tvt', 'net_thickness_payzone_by_tvt']
  },
  {
    id: 'concept:non_net_thickness',
    name: 'Non-Net Thickness',
    canonicalColumn: 'non_net_thickness_reservoir_by_md',
    family: 'reservoir_property',
    description: 'Non-net (non-pay) thickness.',
    defaultUnit: 'm',
    synonyms: ['non_net_thickness_rock_by_md', 'non_net_thickness_reservoir_by_md', 'non_net_thickness_payzone_by_md', 'non_net_thickness_rock_by_tst', 'non_net_thickness_reservoir_by_tst', 'non_net_thickness_payzone_by_tst', 'non_net_thickness_rock_by_tvdss', 'non_net_thickness_reservoir_by_tvdss', 'non_net_thickness_payzone_by_tvdss', 'non_net_thickness_rock_by_tvt', 'non_net_thickness_reservoir_by_tvt', 'non_net_thickness_payzone_by_tvt']
  },
  {
    id: 'concept:unknown_thickness',
    name: 'Unknown Thickness',
    canonicalColumn: 'unknown_thickness_reservoir_by_md',
    family: 'reservoir_property',
    description: 'Thickness with uncertain net/gross classification.',
    defaultUnit: 'm',
    synonyms: ['unknown_thickness_rock_by_md', 'unknown_thickness_reservoir_by_md', 'unknown_thickness_payzone_by_md', 'unknown_thickness_rock_by_tst', 'unknown_thickness_reservoir_by_tst', 'unknown_thickness_payzone_by_tst', 'unknown_thickness_rock_by_tvdss', 'unknown_thickness_reservoir_by_tvdss', 'unknown_thickness_payzone_by_tvdss', 'unknown_thickness_rock_by_tvt', 'unknown_thickness_reservoir_by_tvt', 'unknown_thickness_payzone_by_tvt']
  },
  {
    id: 'concept:log_derived_kh',
    name: 'Log-derived kh',
    canonicalColumn: 'log_derived_kh_md_m',
    family: 'reservoir_property',
    description: 'Permeability-thickness from log interpretation.',
    defaultUnit: 'md.m',
    synonyms: ['log_derived_kh_md_m']
  },
  {
    id: 'concept:pvt_bo',
    name: 'PVT Oil FVF (Bo)',
    canonicalColumn: 'pvt_bo',
    family: 'pvt_property',
    description: 'Oil formation volume factor Bo.',
    defaultUnit: 'bbl/stb',
    synonyms: ['pvt_bo']
  },
  {
    id: 'concept:pvt_bg',
    name: 'PVT Gas FVF (Bg)',
    canonicalColumn: 'pvt_bg',
    family: 'pvt_property',
    description: 'Gas formation volume factor Bg.',
    defaultUnit: 'rm3/sm3',
    synonyms: ['pvt_bg']
  },
  {
    id: 'concept:pvt_bw',
    name: 'PVT Water FVF (Bw)',
    canonicalColumn: 'pvt_bw',
    family: 'pvt_property',
    description: 'Water formation volume factor Bw.',
    defaultUnit: '-',
    synonyms: ['pvt_bw']
  },
  {
    id: 'concept:pvt_rs',
    name: 'Solution GOR (Rs)',
    canonicalColumn: 'pvt_rs_scfstb',
    family: 'pvt_property',
    description: 'Solution gas-oil ratio Rs.',
    defaultUnit: 'scf/stb',
    synonyms: ['pvt_rs_scfstb']
  },
  {
    id: 'concept:fluid_type',
    name: 'Fluid Type',
    canonicalColumn: 'fluid_type',
    family: 'classification',
    description: 'Fluid type / codes (oil, gas, condensate, etc.).',
    synonyms: ['fluid_type', 'fluid_type_codes', 'dim_fluid_type']
  },
  {
    id: 'concept:event_type',
    name: 'Event Type',
    canonicalColumn: 'event_type',
    family: 'event',
    description: 'Well event type (workover, intervention, downtime, etc.).',
    synonyms: ['event_type']
  },
  {
    id: 'concept:event_metadata',
    name: 'Event Metadata',
    canonicalColumn: 'event_meta',
    family: 'event',
    description: 'Additional metadata associated with a well event.',
    synonyms: ['event_meta', 'event_id']
  },
  {
    id: 'concept:test_type',
    name: 'Test Type',
    canonicalColumn: 'dim_test_type',
    family: 'test_metadata',
    description: 'Well test or PTA test type.',
    synonyms: ['dim_test_type', 'pta_test_type']
  },
  {
    id: 'concept:test_quality',
    name: 'Test Quality',
    canonicalColumn: 'dim_test_quality',
    family: 'test_metadata',
    description: 'Quality classification of the test.',
    synonyms: ['dim_test_quality', 'is_good', 'is_actual_test']
  }
];

// ============================================================================
// ENHANCED EDGE MODEL
// ============================================================================

export interface EnhancedGraphEdge {
  id: string;
  source: string;
  target: string;
  
  relationshipType: RelationshipType;
  cardinality: Cardinality;
  confidence: number;  // 0-1
  
  // Relationship metadata
  label?: string;
  description?: string;
  
  // For JOINS_ON relationships
  joinKeys?: { leftKey: string; rightKey: string }[];
  joinType?: 'inner' | 'left' | 'right' | 'outer';
  
  // For CORRELATES relationships
  correlationCoefficient?: number;
  correlationType?: 'positive' | 'negative';
  
  // For DERIVED_FROM relationships
  transformation?: string;
  expression?: string;
  
  // Detection provenance
  detectedBy: string[];  // ['PATTERN', 'CONTENT', 'STATISTICS', 'LLM', 'USER']
  isUserConfirmed: boolean;
  
  // Temporal
  createdAt: Date;
  updatedAt?: Date;
  validFrom?: Date;
  validTo?: Date;
  
  // Quality
  dataQuality?: number;  // Quality of the relationship data
  
  // UI state
  isVisible?: boolean;
  strokeWidth?: number;
  color?: string;
}

// ============================================================================
// TIME SERIES CONFIG
// ============================================================================

export interface TimeSeriesConfig {
  // Detection
  dateColumn: string;
  valueColumn?: string;
  
  // Frequency analysis
  frequency: 'realtime' | 'minute' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'irregular';
  avgIntervalMs: number;
  
  // Gap analysis
  gaps: TimeSeriesGap[];
  gapPercentage: number;
  
  // Trend & seasonality
  trend: 'increasing' | 'decreasing' | 'stable' | 'cyclical' | 'unknown';
  seasonality?: 'daily' | 'weekly' | 'monthly' | 'yearly' | 'none';
  
  // Time range
  startDate?: Date;
  endDate?: Date;
  totalPoints: number;
  
  // Aggregation hints
  suggestedAggregation: 'sum' | 'avg' | 'max' | 'min' | 'last' | 'first' | 'count';
  
  // Timezone
  timezone?: string;
}

export interface TimeSeriesGap {
  startDate: Date;
  endDate: Date;
  missingPoints: number;
  gapDurationMs: number;
}

// ============================================================================
// DATA LINEAGE
// ============================================================================

export interface LineageNode {
  id: string;
  type: 'source' | 'transform' | 'output' | 'external';
  name: string;
  description?: string;
  
  // Source info
  sourceSystem?: string;
  sourceFile?: string;
  sourceUrl?: string;
  importedAt?: Date;
  
  // Transform info
  transformType?: 'join' | 'filter' | 'aggregate' | 'map' | 'clean' | 'enrich' | 'dedupe';
  expression?: string;
  parameters?: Record<string, any>;
  
  // Output info
  targetTable?: string;
  targetColumn?: string;
  
  // Quality
  rowsIn?: number;
  rowsOut?: number;
  qualityScore?: number;
}

export interface LineageEdge {
  id: string;
  from: string;
  to: string;
  transformDescription?: string;
  dataFlow: 'forward' | 'backward';
  columnsAffected?: string[];
}

export interface DataLineage {
  nodes: LineageNode[];
  edges: LineageEdge[];
}

// ============================================================================
// ASSET HIERARCHY
// ============================================================================

export interface AssetHierarchy {
  root: AssetNode;
  roots: AssetNode[];           // Multiple roots for UI tree view
  flatNodes: Map<string, AssetNode>;
  levels: string[];             // ['field', 'platform', 'well', 'zone']
  totalAssets: number;          // Total count of detected assets
  maxDepth: number;             // Maximum depth of hierarchy
  assetTypes: AssetType[];      // Asset types present
}

export interface AssetNode {
  id: string;
  name: string;
  assetType: AssetType;
  level: number;
  parent?: AssetNode;
  children: AssetNode[];
  
  // Linked data
  tables: string[];      // Table IDs associated with this asset
  columns: string[];     // Key columns for this asset
  timeSeries: string[];  // Time series IDs
  
  // Aggregated metrics
  totalRows: number;
  qualityScore: number;
  completeness: number;
  
  // Metadata
  metadata: Record<string, any>;
}

// ============================================================================
// ENHANCED KNOWLEDGE GRAPH
// ============================================================================

export interface EnhancedKnowledgeGraph {
  // Core graph
  nodes: EnhancedGraphNode[];
  edges: EnhancedGraphEdge[];
  
  // Hierarchy
  assetHierarchy: AssetHierarchy | null;
  
  // Lineage
  lineage: DataLineage;
  
  // Time series
  timeSeriesAnalysis: Map<string, TimeSeriesConfig>;
  
  // Domain model
  ontologyMappings: Map<string, OntologyClass>;
  
  // Quality summary
  qualitySummary: {
    overallScore: number;      // 0-1 overall quality score
    completeness: number;       // 0-1 data completeness score
    freshness: number;          // 0-1 data freshness score (1 = recent)
    accuracy: number;           // 0-1 estimated accuracy
    consistency: number;        // 0-1 consistency across tables
    lastUpdated: Date | null;   // When data was last updated
    totalTables: number;
    totalColumns: number;
    totalRelationships: number;
    issueCount: number;
  };
  
  // Metadata
  createdAt: Date;
  updatedAt: Date;
  version: string;
}

// ============================================================================
// ASSET HIERARCHY DETECTOR
// ============================================================================

/**
 * Patterns for detecting asset types from column names
 */
const ASSET_PATTERNS: Record<AssetType, string[]> = {
  company: ['company', 'operator', 'organization', 'org'],
  field: ['field', 'block', 'asset', 'area', 'license', 'concession'],
  platform: ['platform', 'facility', 'fpso', 'rig', 'installation'],
  well: ['well', 'wellbore', 'uwi', 'api', 'well_name', 'wellid'],
  wellbore: ['wellbore', 'bore', 'lateral', 'sidetrack'],
  completion: ['completion', 'perf', 'perforation', 'interval'],
  zone: ['formation', 'zone', 'reservoir', 'layer', 'horizon', 'interval'],
  sensor: ['sensor', 'gauge', 'meter', 'tag', 'instrument', 'device'],
  reservoir: ['reservoir', 'pool', 'accumulation'],
  unknown: []
};

/**
 * Hierarchy order (parent → child)
 */
const HIERARCHY_ORDER: AssetType[] = [
  'company',
  'field',
  'platform',
  'well',
  'wellbore',
  'completion',
  'zone',
  'sensor'
];

/**
 * Detect asset type from column name
 */
export function detectAssetType(columnName: string): AssetType {
  const normalized = columnName.toLowerCase().replace(/[_\-\s]+/g, '');
  
  for (const [assetType, patterns] of Object.entries(ASSET_PATTERNS)) {
    for (const pattern of patterns) {
      if (normalized.includes(pattern)) {
        return assetType as AssetType;
      }
    }
  }
  
  return 'unknown';
}

/**
 * Detect ontology class from table/column context
 */
export function detectOntologyClass(tableName: string, columns: string[]): OntologyClass {
  const tableNorm = tableName.toLowerCase();
  const colsNorm = columns.map(c => c.toLowerCase()).join(' ');
  
  // Production data
  if (tableNorm.includes('production') || tableNorm.includes('prod')) {
    return 'osdu:ProductionVolume';
  }
  
  // Well tests
  if (tableNorm.includes('test') || tableNorm.includes('pta')) {
    if (colsNorm.includes('pressure') || colsNorm.includes('transient')) {
      return 'custom:PTA';
    }
    return 'osdu:FormationTest';
  }
  
  // Well info
  if (tableNorm.includes('well') && (tableNorm.includes('info') || tableNorm.includes('header') || tableNorm.includes('master'))) {
    return 'osdu:Well';
  }
  
  // Allocation
  if (tableNorm.includes('allocation') || tableNorm.includes('split')) {
    return 'custom:Allocation';
  }
  
  return 'unknown';
}

// ============================================================================
// TABLE ONTOLOGY DETECTOR
// ============================================================================

export function detectTableOntology(
  tableName: string,
  columns: string[]
): { ontology: TableOntology; grain: TableGrain } {
  const name = tableName.toLowerCase();
  const cols = columns.map(c => c.toLowerCase());
  const colSet = new Set(cols);

  const has = (needle: string) => cols.some(c => c.includes(needle));

  // Production-level tables
  if (name.includes('daily_production') ||
      (has('actual_oil_rate') && has('date_stamp'))) {
    return { ontology: 'ProductionLevel', grain: 'Daily' };
  }

  if (name.includes('monthly_well_split') ||
      (has('raw_oil_rate_avg') && has('date_m'))) {
    return { ontology: 'ProductionLevel', grain: 'Monthly' };
  }

  // Allocation tables
  if (name.includes('allocation') ||
      has('allocation_factor') ||
      has('mkw') || has('mke')) {
    return { ontology: 'AllocationLevel', grain: has('date_stamp') ? 'Daily' : 'Unknown' };
  }

  // Test-level tables (well tests, MDT, DST)
  if (name.includes('well_test_results') ||
      has('test_duration_hours')) {
    return { ontology: 'TestLevel', grain: 'Test' };
  }

  if (name.includes('formation_testing_results') ||
      has('drill_stem_test_id')) {
    return { ontology: 'TestLevel', grain: 'Test' };
  }

  // PTA / pressure transient analysis
  if (name.includes('pta_ft') || has('pstar_psia') || has('pta_test_type')) {
    return { ontology: 'PTALevel', grain: 'Test' };
  }

  if (name.includes('pressure_transient_analysis') || has('permeability_thickness_md_m')) {
    return { ontology: 'PTALevel', grain: 'Test' };
  }

  if (name.includes('pstar_monthly')) {
    return { ontology: 'PTALevel', grain: 'Monthly' };
  }

  // Event tables
  if (name.includes('well_events') || has('event_type')) {
    return { ontology: 'EventLevel', grain: 'Event' };
  }

  // Reservoir property tables
  if (name.includes('formation_pp_properties') || has('avg_porosity_rock_by_md')) {
    return { ontology: 'ReservoirPropertyLevel', grain: 'Static' };
  }

  // Dimension / master data tables
  if (name.includes('well_info') ||
      (colSet.has('well_name') && !has('rate') && !has('pressure') && !has('event_type'))) {
    return { ontology: 'Dimension', grain: 'Static' };
  }

  return { ontology: 'Other', grain: 'Unknown' };
}

// ============================================================================
// TIME SERIES ANALYZER
// ============================================================================

/**
 * Analyze time series characteristics of a column
 */
export function analyzeTimeSeries(
  data: Record<string, any>[],
  dateColumn: string,
  valueColumn?: string
): TimeSeriesConfig | null {
  if (!data || data.length < 2) return null;
  
  // Parse dates
  const dates: Date[] = [];
  const values: number[] = [];
  
  for (const row of data) {
    const dateVal = row[dateColumn];
    if (!dateVal) continue;
    
    const parsed = new Date(dateVal);
    if (!isNaN(parsed.getTime())) {
      dates.push(parsed);
      
      if (valueColumn && row[valueColumn] !== undefined) {
        const numVal = parseFloat(row[valueColumn]);
        if (!isNaN(numVal)) values.push(numVal);
      }
    }
  }
  
  if (dates.length < 2) return null;
  
  // Sort by date
  const sortedDates = dates.sort((a, b) => a.getTime() - b.getTime());
  
  // Calculate intervals
  const intervals: number[] = [];
  for (let i = 1; i < sortedDates.length; i++) {
    intervals.push(sortedDates[i].getTime() - sortedDates[i-1].getTime());
  }
  
  const avgInterval = intervals.reduce((a, b) => a + b, 0) / intervals.length;
  
  // Detect frequency
  const frequency = detectFrequency(avgInterval);
  
  // Detect gaps (intervals > 2x average)
  const gaps: TimeSeriesGap[] = [];
  for (let i = 1; i < sortedDates.length; i++) {
    const interval = sortedDates[i].getTime() - sortedDates[i-1].getTime();
    if (interval > avgInterval * 2) {
      gaps.push({
        startDate: sortedDates[i-1],
        endDate: sortedDates[i],
        missingPoints: Math.floor(interval / avgInterval) - 1,
        gapDurationMs: interval
      });
    }
  }
  
  // Detect trend
  const trend = values.length > 2 ? detectTrend(values) : 'unknown';
  
  // Suggest aggregation
  const suggestedAggregation = suggestAggregation(valueColumn || '', values);
  
  return {
    dateColumn,
    valueColumn,
    frequency,
    avgIntervalMs: avgInterval,
    gaps,
    gapPercentage: gaps.length / (sortedDates.length - 1),
    trend,
    seasonality: detectSeasonality(sortedDates, values),
    startDate: sortedDates[0],
    endDate: sortedDates[sortedDates.length - 1],
    totalPoints: sortedDates.length,
    suggestedAggregation
  };
}

function detectFrequency(avgIntervalMs: number): TimeSeriesConfig['frequency'] {
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const week = 7 * day;
  const month = 30 * day;
  const year = 365 * day;
  
  if (avgIntervalMs < minute) return 'realtime';
  if (avgIntervalMs < hour) return 'minute';
  if (avgIntervalMs < day) return 'hourly';
  if (avgIntervalMs < week) return 'daily';
  if (avgIntervalMs < month) return 'weekly';
  if (avgIntervalMs < year) return 'monthly';
  if (avgIntervalMs >= year) return 'yearly';
  return 'irregular';
}

function detectTrend(values: number[]): TimeSeriesConfig['trend'] {
  if (values.length < 3) return 'unknown';
  
  // Simple linear regression slope
  const n = values.length;
  const xMean = (n - 1) / 2;
  const yMean = values.reduce((a, b) => a + b, 0) / n;
  
  let numerator = 0;
  let denominator = 0;
  
  for (let i = 0; i < n; i++) {
    numerator += (i - xMean) * (values[i] - yMean);
    denominator += (i - xMean) ** 2;
  }
  
  const slope = denominator !== 0 ? numerator / denominator : 0;
  const normalizedSlope = slope / (yMean || 1);
  
  if (Math.abs(normalizedSlope) < 0.01) return 'stable';
  if (normalizedSlope > 0.05) return 'increasing';
  if (normalizedSlope < -0.05) return 'decreasing';
  return 'stable';
}

function detectSeasonality(dates: Date[], values: number[]): TimeSeriesConfig['seasonality'] {
  // Simple seasonality detection based on date range
  if (dates.length < 30) return 'none';
  
  const rangeMs = dates[dates.length - 1].getTime() - dates[0].getTime();
  const rangeDays = rangeMs / (24 * 60 * 60 * 1000);
  
  if (rangeDays > 365 * 2) return 'yearly';
  if (rangeDays > 90) return 'monthly';
  if (rangeDays > 14) return 'weekly';
  if (rangeDays > 3) return 'daily';
  
  return 'none';
}

function suggestAggregation(columnName: string, values: number[]): TimeSeriesConfig['suggestedAggregation'] {
  const name = columnName.toLowerCase();
  
  // Volume/count → sum
  if (name.includes('volume') || name.includes('count') || name.includes('qty') || 
      name.includes('production') || name.includes('injection')) {
    return 'sum';
  }
  
  // Rate/ratio → avg
  if (name.includes('rate') || name.includes('ratio') || name.includes('percent') ||
      name.includes('efficiency')) {
    return 'avg';
  }
  
  // Pressure/temperature → avg or last
  if (name.includes('pressure') || name.includes('temperature') || name.includes('level')) {
    return 'avg';
  }
  
  // Default based on data variance
  if (values.length > 0) {
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
    const cv = Math.sqrt(variance) / (mean || 1);
    
    // High variance → sum (likely cumulative)
    if (cv > 1) return 'sum';
  }
  
  return 'avg';
}

// ============================================================================
// RELATIONSHIP DETECTOR
// ============================================================================

/**
 * Detect relationship type between two columns
 */
export function detectRelationshipType(
  sourceCol: ColumnDef,
  targetCol: ColumnDef,
  sourceData: any[],
  targetData: any[],
  correlation?: number,
  sourceTableId?: string,
  targetTableId?: string
): { type: RelationshipType; cardinality: Cardinality; confidence: number } | null {
  
  const sourceName = sourceCol.name.toLowerCase();
  const targetName = targetCol.name.toLowerCase();
  
  // OPTIMIZATION: Early exit for obviously unrelated columns
  // Only check columns that look like potential join keys
  const sourceJoinable = looksLikeJoinableColumn(sourceCol.name);
  const targetJoinable = looksLikeJoinableColumn(targetCol.name);
  
  // If neither looks like a key, skip expensive overlap calculation
  if (!sourceJoinable && !targetJoinable && !correlation) {
    return null;
  }
  
  // Same column name = potential SAME_AS or JOINS_ON
  if (normalizeColumnName(sourceName) === normalizeColumnName(targetName)) {
    const overlap = calculateValueOverlap(
      sourceCol.name, targetCol.name, sourceData, targetData,
      sourceTableId || 'src', targetTableId || 'tgt'
    );
    
    if (overlap > 0.9) {
      return { type: 'SAME_AS', cardinality: '1:1', confidence: overlap };
    }
    if (overlap > 0.3) {
      return { type: 'JOINS_ON', cardinality: detectCardinality(sourceData, targetData, sourceCol.name, targetCol.name), confidence: overlap };
    }
  }
  
  // Correlation relationship
  if (correlation !== undefined && Math.abs(correlation) > 0.5) {
    return { 
      type: 'CORRELATES', 
      cardinality: 'N:M', 
      confidence: Math.abs(correlation) 
    };
  }
  
  // FK pattern detection (id, _id, key)
  if (sourceName.endsWith('_id') || sourceName.endsWith('id') || sourceName.includes('key')) {
    if (targetName.includes(sourceName.replace(/_?id$/, '')) || 
        sourceName.includes(targetName.replace(/_?id$/, ''))) {
      return { type: 'REFERENCES', cardinality: 'N:1', confidence: 0.7 };
    }
  }
  
  return null;
}

function normalizeColumnName(name: string): string {
  return name.toLowerCase()
    .replace(/[_\-\s]+/g, '')
    .replace(/^dim/, '')
    .replace(/^fact/, '')
    .replace(/id$/, '')
    .replace(/key$/, '');
}

// OPTIMIZATION: Pre-computed value sets cache
const valueSetCache = new Map<string, Set<string>>();

function getValueSet(colName: string, data: any[], cacheKey: string): Set<string> {
  if (valueSetCache.has(cacheKey)) {
    return valueSetCache.get(cacheKey)!;
  }
  // OPTIMIZATION: Sample only first 500 rows for large datasets
  const sampleData = data.length > 500 ? data.slice(0, 500) : data;
  const vals = new Set(sampleData.map(r => String(r[colName] || '').toLowerCase().trim()).filter(Boolean));
  valueSetCache.set(cacheKey, vals);
  return vals;
}

function calculateValueOverlap(col1: string, col2: string, data1: any[], data2: any[], tableKey1: string, tableKey2: string): number {
  const vals1 = getValueSet(col1, data1, `${tableKey1}_${col1}`);
  const vals2 = getValueSet(col2, data2, `${tableKey2}_${col2}`);
  
  if (vals1.size === 0 || vals2.size === 0) return 0;
  
  let overlap = 0;
  vals1.forEach(v => { if (vals2.has(v)) overlap++; });
  
  return overlap / Math.min(vals1.size, vals2.size);
}

// OPTIMIZATION: Check if column looks like a key (for early filtering)
function looksLikeJoinableColumn(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.includes('id') || 
         lower.includes('key') || 
         lower.includes('code') ||
         lower.includes('name') ||
         lower.includes('date') ||
         lower.includes('well') ||
         lower.includes('field') ||
         lower.includes('zone') ||
         lower.includes('formation') ||
         lower.endsWith('_no') ||
         lower.endsWith('_num');
}

function detectCardinality(data1: any[], data2: any[], col1: string, col2: string): Cardinality {
  // OPTIMIZATION: Sample for large datasets
  const sample1 = data1.length > 500 ? data1.slice(0, 500) : data1;
  const sample2 = data2.length > 500 ? data2.slice(0, 500) : data2;
  
  const vals1 = sample1.map(r => String(r[col1] || ''));
  const vals2 = sample2.map(r => String(r[col2] || ''));
  
  const unique1 = new Set(vals1).size;
  const unique2 = new Set(vals2).size;
  
  const ratio1 = unique1 / vals1.length;
  const ratio2 = unique2 / vals2.length;
  
  // Both have high uniqueness = 1:1
  if (ratio1 > 0.9 && ratio2 > 0.9) return '1:1';
  
  // Left has high uniqueness, right has low = 1:N
  if (ratio1 > 0.9 && ratio2 < 0.5) return '1:N';
  
  // Right has high uniqueness, left has low = N:1
  if (ratio2 > 0.9 && ratio1 < 0.5) return 'N:1';
  
  // Both have low uniqueness = N:M
  return 'N:M';
}

// ============================================================================
// MAIN BUILDER
// ============================================================================

export class EnterpriseKnowledgeGraphBuilder {
  private nodes: Map<string, EnhancedGraphNode> = new Map();
  private edges: Map<string, EnhancedGraphEdge> = new Map();
  private lineageNodes: Map<string, LineageNode> = new Map();
  private lineageEdges: LineageEdge[] = [];
  private timeSeriesAnalysis: Map<string, TimeSeriesConfig> = new Map();
  private concepts: DomainConcept[] = CORE_CONCEPTS;
  
  /**
   * Build enhanced knowledge graph from tables and metadata
   */
  async build(
    tables: TableDef[],
    metadata: Map<string, TableMetadata>,
    data: Map<string, Record<string, any>[]>
  ): Promise<EnhancedKnowledgeGraph> {
    console.log('[EnterpriseKG] Building enhanced knowledge graph...');
    
    // Phase 1: Create table and column nodes
    this.createTableNodes(tables, metadata);
    // Phase 1b: Create concept nodes and link columns
    this.createConceptNodesAndLinks();
    
    // Phase 2: Detect asset hierarchy
    const assetHierarchy = this.detectAssetHierarchy(tables, metadata);
    
    // Phase 3: Analyze time series
    this.analyzeAllTimeSeries(tables, metadata, data);
    
    // Phase 4: Detect relationships
    this.detectRelationships(tables, metadata, data);
    
    // Phase 5: Build lineage
    this.buildLineage(tables);
    
    // Phase 6: Calculate quality summary
    const qualitySummary = this.calculateQualitySummary(metadata);
    
    console.log(`[EnterpriseKG] Built graph: ${this.nodes.size} nodes, ${this.edges.size} edges`);
    
    return {
      nodes: Array.from(this.nodes.values()),
      edges: Array.from(this.edges.values()),
      assetHierarchy,
      lineage: {
        nodes: Array.from(this.lineageNodes.values()),
        edges: this.lineageEdges
      },
      timeSeriesAnalysis: this.timeSeriesAnalysis,
      ontologyMappings: new Map(),
      qualitySummary,
      createdAt: new Date(),
      updatedAt: new Date(),
      version: '2.0.0'
    };
  }
  
  private createTableNodes(tables: TableDef[], metadata: Map<string, TableMetadata>): void {
    for (const table of tables) {
      const meta = metadata.get(table.id);
      const ontologyClass = detectOntologyClass(table.name, table.columns.map(c => c.name));
      const tableOnt = detectTableOntology(table.name, table.columns.map(c => c.name));
      
      // Create table node
      const tableNode: EnhancedGraphNode = {
        id: table.id,
        name: table.name,
        displayName: table.name.replace(/[_\-]/g, ' ').replace(/\.csv$/i, ''),
        type: 'table',
        childIds: table.columns.map(c => c.id),
        hierarchyLevel: 0,
        hierarchyPath: [table.name],
        ontologyClass,
        tableOntology: tableOnt.ontology,
        tableGrain: tableOnt.grain,
        qualityScore: meta?.columns.reduce((sum, c) => sum + c.quality.completeness, 0) / (meta?.columns.length || 1) || 0,
        completeness: meta?.columns.reduce((sum, c) => sum + c.quality.completeness, 0) / (meta?.columns.length || 1) || 0,
        rowCount: meta?.rowCount,
        sourceFile: table.name,
        importedAt: new Date()
      };
      
      this.nodes.set(tableNode.id, tableNode);
      
      // Create column nodes
      for (const col of table.columns) {
        const colMeta = meta?.columns.find(c => c.columnName === col.name);
        const assetType = detectAssetType(col.name);
        
        const colNode: EnhancedGraphNode = {
          id: col.id,
          name: col.name,
          displayName: col.name.replace(/[_\-]/g, ' '),
          type: 'column',
          parentId: table.id,
          childIds: [],
          hierarchyLevel: 1,
          hierarchyPath: [table.name, col.name],
          assetType: assetType !== 'unknown' ? assetType : undefined,
          dataType: col.type,
          semanticType: colMeta?.semanticType?.type,
          qualityScore: colMeta?.quality.completeness || 0,
          completeness: colMeta?.quality.completeness || 0,
          statistics: colMeta?.statistics ? {
            min: colMeta.statistics.min,
            max: colMeta.statistics.max,
            mean: colMeta.statistics.mean,
            std: colMeta.statistics.std,
            distinctCount: colMeta.categorical?.uniqueCount,
            nullPercentage: colMeta.quality.nullPercentage
          } : undefined,
          sampleValues: col.sampleValues
        };
        
        this.nodes.set(colNode.id, colNode);
        
        // Create BELONGS_TO edge
        this.addEdge({
          id: `edge_${col.id}_belongs_${table.id}`,
          source: col.id,
          target: table.id,
          relationshipType: 'BELONGS_TO',
          cardinality: 'N:1',
          confidence: 1.0,
          detectedBy: ['STRUCTURE'],
          isUserConfirmed: false,
          createdAt: new Date()
        });
      }
    }
  }
  
  private detectAssetHierarchy(tables: TableDef[], metadata: Map<string, TableMetadata>): AssetHierarchy | null {
    // Find all asset-type columns across tables
    const assetColumns: { table: string; column: string; assetType: AssetType }[] = [];
    
    for (const table of tables) {
      for (const col of table.columns) {
        const assetType = detectAssetType(col.name);
        if (assetType !== 'unknown') {
          assetColumns.push({ table: table.id, column: col.name, assetType });
        }
      }
    }
    
    if (assetColumns.length === 0) return null;
    
    // Group by asset type
    const byType = new Map<AssetType, { table: string; column: string }[]>();
    for (const ac of assetColumns) {
      if (!byType.has(ac.assetType)) byType.set(ac.assetType, []);
      byType.get(ac.assetType)!.push({ table: ac.table, column: ac.column });
    }
    
    // Build hierarchy based on HIERARCHY_ORDER
    const root: AssetNode = {
      id: 'root',
      name: 'Data Assets',
      assetType: 'company',
      level: 0,
      children: [],
      tables: tables.map(t => t.id),
      columns: [],
      timeSeries: [],
      totalRows: Array.from(metadata.values()).reduce((sum, m) => sum + (m.rowCount || 0), 0),
      qualityScore: 0,
      completeness: 0,
      metadata: {}
    };
    
    const flatNodes = new Map<string, AssetNode>();
    flatNodes.set(root.id, root);
    
    let currentLevel = 1;
    for (const assetType of HIERARCHY_ORDER) {
      const cols = byType.get(assetType);
      if (!cols) continue;
      
      const node: AssetNode = {
        id: `asset_${assetType}`,
        name: assetType.charAt(0).toUpperCase() + assetType.slice(1) + 's',
        assetType,
        level: currentLevel,
        parent: root,
        children: [],
        tables: cols.map(c => c.table),
        columns: cols.map(c => c.column),
        timeSeries: [],
        totalRows: 0,
        qualityScore: 0,
        completeness: 0,
        metadata: { columnCount: cols.length }
      };
      
      root.children.push(node);
      flatNodes.set(node.id, node);
      currentLevel++;
    }
    
    // Calculate statistics for enhanced hierarchy
    const detectedTypes = HIERARCHY_ORDER.filter(t => byType.has(t));
    const totalAssets = flatNodes.size;
    const maxDepth = currentLevel;
    
    return {
      root,
      roots: [root],  // For UI tree view compatibility
      flatNodes,
      levels: detectedTypes,
      totalAssets,
      maxDepth,
      assetTypes: detectedTypes
    };
  }

  // ========================================================================
  // CONCEPT NODES AND LINKS
  // ========================================================================

  private createConceptNodesAndLinks(): void {
    // Create one node per concept
    for (const concept of this.concepts) {
      const node: EnhancedGraphNode = {
        id: concept.id,
        name: concept.name,
        displayName: concept.name,
        type: 'concept',
        childIds: [],
        hierarchyLevel: 0,
        hierarchyPath: ['concepts', concept.name],
        description: concept.description,
        units: concept.defaultUnit,
        qualityScore: 1,
        completeness: 1
      };
      this.nodes.set(node.id, node);
    }

    // Link column nodes to closest matching concepts
    const conceptIndex = this.buildConceptIndex(this.concepts);
    const allNodes = Array.from(this.nodes.values());
    for (const node of allNodes) {
      if (node.type !== 'column') continue;

      const match = this.matchColumnToConcept(node, conceptIndex);
      if (!match) continue;

      node.conceptId = match.concept.id;
      node.conceptName = match.concept.name;

      this.addEdge({
        id: `edge_${node.id}_${match.concept.id}_HAS_CONCEPT`,
        source: node.id,
        target: match.concept.id,
        relationshipType: 'HAS_CONCEPT',
        cardinality: 'N:1',
        confidence: match.confidence,
        detectedBy: ['SEMANTIC', 'PATTERN'],
        isUserConfirmed: false,
        createdAt: new Date()
      });
    }
  }

  private buildConceptIndex(concepts: DomainConcept[]): {
    concept: DomainConcept;
    tokens: string[];
  }[] {
    return concepts.map(concept => ({
      concept,
      tokens: [
        concept.canonicalColumn,
        concept.name,
        ...concept.synonyms
      ].map(t => t.toLowerCase().replace(/[^a-z0-9]+/g, ' '))
    }));
  }

  private matchColumnToConcept(
    columnNode: EnhancedGraphNode,
    conceptIndex: { concept: DomainConcept; tokens: string[] }[]
  ): { concept: DomainConcept; confidence: number } | null {
    const name = columnNode.name.toLowerCase();
    const semantic = columnNode.semanticType?.toLowerCase() || '';
    const unit = columnNode.units?.toLowerCase() || '';

    let best: { concept: DomainConcept; confidence: number } | null = null;

    for (const entry of conceptIndex) {
      let score = 0;

      // Name / synonym match
      for (const token of entry.tokens) {
        const t = token.trim();
        if (!t) continue;
        if (name === t || name.endsWith(`_${t}`) || name.includes(t)) {
          score += 0.6;
        }
      }

      // Semantic type hints
      if (semantic) {
        if (semantic.includes('well_identifier') && entry.concept.id === 'concept:well_identifier') {
          score += 0.6;
        }
        if (semantic.includes('percentage') && entry.concept.id === 'concept:watercut') {
          score += 0.4;
        }
        if (semantic.includes('pressure') && entry.concept.family === 'pressure') {
          score += 0.5;
        }
        if (semantic.includes('flow_rate') && (entry.concept.family === 'volume' || entry.concept.family === 'rate')) {
          score += 0.4;
        }
      }

      // Unit hints
      if (unit && entry.concept.defaultUnit && unit === entry.concept.defaultUnit.toLowerCase()) {
        score += 0.3;
      }

      if (score <= 0) continue;

      if (!best || score > best.confidence) {
        best = { concept: entry.concept, confidence: Math.min(score, 1) };
      }
    }

    // Only accept reasonably confident matches
    if (!best || best.confidence < 0.5) return null;
    return best;
  }
  
  private analyzeAllTimeSeries(
    tables: TableDef[],
    metadata: Map<string, TableMetadata>,
    data: Map<string, Record<string, any>[]>
  ): void {
    for (const table of tables) {
      const tableData = data.get(table.id);
      if (!tableData || tableData.length < 2) continue;
      
      // Find date columns
      const dateColumns = table.columns.filter(c => 
        c.type === DataType.DATE || 
        c.name.toLowerCase().includes('date') ||
        c.name.toLowerCase().includes('time')
      );
      
      // Find numeric columns
      const numericColumns = table.columns.filter(c => c.type === DataType.NUMBER);
      
      for (const dateCol of dateColumns) {
        for (const numCol of numericColumns) {
          const analysis = analyzeTimeSeries(tableData, dateCol.name, numCol.name);
          if (analysis) {
            const key = `${table.id}_${dateCol.name}_${numCol.name}`;
            this.timeSeriesAnalysis.set(key, analysis);
            
            // Update column node
            const colNode = this.nodes.get(numCol.id);
            if (colNode) {
              colNode.isTimeSeries = true;
              colNode.timeSeriesConfig = analysis;
            }
          }
        }
      }
    }
    
    console.log(`[EnterpriseKG] Analyzed ${this.timeSeriesAnalysis.size} time series`);
  }
  
  private detectRelationships(
    tables: TableDef[],
    metadata: Map<string, TableMetadata>,
    data: Map<string, Record<string, any>[]>
  ): void {
    // OPTIMIZATION: Clear cache at start
    valueSetCache.clear();
    
    // OPTIMIZATION: Limit comparisons to prevent memory explosion
    const MAX_EDGES = 200;
    let edgeCount = 0;
    
    // Detect relationships between columns across tables
    for (let i = 0; i < tables.length && edgeCount < MAX_EDGES; i++) {
      for (let j = i + 1; j < tables.length && edgeCount < MAX_EDGES; j++) {
        const t1 = tables[i];
        const t2 = tables[j];
        const data1 = data.get(t1.id) || [];
        const data2 = data.get(t2.id) || [];
        const meta1 = metadata.get(t1.id);
        const meta2 = metadata.get(t2.id);
        
        // OPTIMIZATION: Only check columns that look like keys
        const joinableCols1 = t1.columns.filter(c => looksLikeJoinableColumn(c.name));
        const joinableCols2 = t2.columns.filter(c => looksLikeJoinableColumn(c.name));
        
        for (const col1 of joinableCols1) {
          for (const col2 of joinableCols2) {
            if (edgeCount >= MAX_EDGES) break;
            
            // Get correlation if available
            let correlation: number | undefined;
            const corrs1 = meta1?.correlations?.strongCorrelations || [];
            const corrMatch = corrs1.find(c => 
              (c.col1 === col1.name && c.col2 === col2.name) ||
              (c.col2 === col1.name && c.col1 === col2.name)
            );
            if (corrMatch) correlation = corrMatch.correlation;
            
            const rel = detectRelationshipType(col1, col2, data1, data2, correlation, t1.id, t2.id);
            
            if (rel && rel.confidence > 0.3) {
              this.addEdge({
                id: `edge_${col1.id}_${col2.id}_${rel.type}`,
                source: col1.id,
                target: col2.id,
                relationshipType: rel.type,
                cardinality: rel.cardinality,
                confidence: rel.confidence,
                correlationCoefficient: correlation,
                correlationType: correlation !== undefined ? (correlation > 0 ? 'positive' : 'negative') : undefined,
                detectedBy: ['PATTERN', 'CONTENT', 'STATISTICS'],
                isUserConfirmed: false,
                createdAt: new Date()
              });
              edgeCount++;
            }
          }
        }
      }
    }
    
    // OPTIMIZATION: Clear cache after use
    valueSetCache.clear();
    
    // Add intra-table correlations
    for (const table of tables) {
      const meta = metadata.get(table.id);
      const strongCorrs = meta?.correlations?.strongCorrelations || [];
      
      for (const corr of strongCorrs) {
        const col1 = table.columns.find(c => c.name === corr.col1);
        const col2 = table.columns.find(c => c.name === corr.col2);
        
        if (col1 && col2) {
          this.addEdge({
            id: `edge_corr_${col1.id}_${col2.id}`,
            source: col1.id,
            target: col2.id,
            relationshipType: 'CORRELATES',
            cardinality: 'N:M',
            confidence: Math.abs(corr.correlation),
            correlationCoefficient: corr.correlation,
            correlationType: corr.correlation > 0 ? 'positive' : 'negative',
            label: `${(corr.correlation * 100).toFixed(0)}%`,
            detectedBy: ['STATISTICS'],
            isUserConfirmed: false,
            createdAt: new Date()
          });
        }
      }
    }
  }
  
  private buildLineage(tables: TableDef[]): void {
    // Create source nodes for each table
    for (const table of tables) {
      const lineageNode: LineageNode = {
        id: `lineage_source_${table.id}`,
        type: 'source',
        name: table.name,
        sourceFile: table.name,
        importedAt: new Date()
      };
      this.lineageNodes.set(lineageNode.id, lineageNode);
    }
    
    // Create a potential merge output node
    if (tables.length > 1) {
      const mergeNode: LineageNode = {
        id: 'lineage_merge_output',
        type: 'output',
        name: 'Merged Output',
        targetTable: 'unified_table'
      };
      this.lineageNodes.set(mergeNode.id, mergeNode);
      
      // Create edges from sources to output
      for (const table of tables) {
        this.lineageEdges.push({
          id: `lineage_edge_${table.id}_merge`,
          from: `lineage_source_${table.id}`,
          to: 'lineage_merge_output',
          transformDescription: 'Join/Merge',
          dataFlow: 'forward'
        });
      }
    }
  }
  
  private addEdge(edge: EnhancedGraphEdge): void {
    // Avoid duplicates
    const existingKey = `${edge.source}_${edge.target}_${edge.relationshipType}`;
    if (!this.edges.has(existingKey)) {
      this.edges.set(existingKey, edge);
    }
  }
  
  private calculateQualitySummary(metadata: Map<string, TableMetadata>) {
    const allColumns: ColumnMetadata[] = [];
    let totalRows = 0;
    
    for (const meta of metadata.values()) {
      allColumns.push(...meta.columns);
      totalRows += meta.rowCount || 0;
    }
    
    const avgCompleteness = allColumns.length > 0
      ? allColumns.reduce((sum, c) => sum + c.quality.completeness, 0) / allColumns.length
      : 0;
    
    // Calculate consistency (based on null percentage variance)
    const nullPercentages = allColumns.map(c => c.quality.nullPercentage);
    const avgNull = nullPercentages.reduce((a, b) => a + b, 0) / (nullPercentages.length || 1);
    const nullVariance = nullPercentages.reduce((sum, n) => sum + Math.pow(n - avgNull, 2), 0) / (nullPercentages.length || 1);
    const consistency = Math.max(0, 1 - (Math.sqrt(nullVariance) / 100));
    
    // Calculate accuracy (based on type inference confidence)
    const avgAccuracy = allColumns.length > 0
      ? allColumns.reduce((sum, c) => sum + (c.inferredType?.confidence || 0.8), 0) / allColumns.length
      : 0.85;
    
    // Issues count
    const issueCount = allColumns.filter(c => 
      c.quality.completeness < 0.8 || c.quality.nullPercentage > 20
    ).length;
    
    return {
      overallScore: (avgCompleteness * 0.4 + consistency * 0.3 + avgAccuracy * 0.3),
      completeness: avgCompleteness,
      freshness: 0.95, // Assume recent data for now
      accuracy: avgAccuracy,
      consistency: consistency,
      lastUpdated: new Date(),
      totalTables: metadata.size,
      totalColumns: allColumns.length,
      totalRelationships: this.edges.size,
      issueCount
    };
  }
}

// Singleton instance
export const enterpriseKnowledgeGraphBuilder = new EnterpriseKnowledgeGraphBuilder();
