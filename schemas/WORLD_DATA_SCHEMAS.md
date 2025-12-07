# World Data Schemas

## Overview
This schema set provides comprehensive golden schemas for world demographic, health, economic, energy, and social indicator data.

## Data Sources
The schemas are designed to work with the following datasets in `../world_data/`:

1. **Happiness Index** (2015-2019.csv)
2. **Country Demographics** (countries of the world.csv)
3. **Life Expectancy & Health** (Life Expectancy Data.csv)
4. **Energy Consumption** (World Energy Consumption.csv)
5. **Population Statistics** (world_population.csv)
6. **Education Statistics** (EdStats*.csv)

## Schema Definitions

### 1. country_master
**Purpose**: Master reference table for countries
**Grain**: 1 row per country
**Primary Key**: country

**Key Columns**:
- `country`: Country name (primary identifier)
- `country_code`: ISO 3-letter code (e.g., USA, CHN, IND)
- `region`: Geographic region/continent
- `capital`: Capital city
- `population`: Current population count
- `area_sq_mi`: Land area in square miles
- `pop_density`: Population density per sq mile
- `gdp_per_capita`: GDP per capita in USD
- `literacy_rate`: Literacy rate percentage
- `birthrate`, `deathrate`: Vital statistics per 1000
- `infant_mortality`: Infant deaths per 1000 births
- `agriculture_pct`, `industry_pct`, `service_pct`: Economic sector breakdown

**Use Cases**:
- Geographic and demographic master data
- Joins with all temporal fact tables
- Reference data for dropdowns and filters

---

### 2. happiness_index
**Purpose**: Annual happiness scores and contributing factors
**Grain**: 1 row per (country, year)
**Primary Keys**: country, year
**Foreign Keys**: country → country_master.country

**Key Columns**:
- `country`: Country name
- `year`: Year of measurement (2015-2019)
- `happiness_rank`: Global ranking
- `happiness_score`: Overall score (0-10 scale)
- `gdp_per_capita`: Economic contribution to happiness
- `family`: Family/social support score
- `health_life_expectancy`: Health contribution
- `freedom`: Freedom to make life choices
- `trust_government`: Trust in government (corruption perception)
- `generosity`: Charitable giving score
- `dystopia_residual`: Unexplained happiness factor

**Use Cases**:
- Social wellbeing analysis
- Quality of life comparisons
- Correlation with economic indicators
- Time series analysis of happiness trends

**Example Mappings**:
```
Source: "Country" → Target: "country"
Source: "Happiness Score" → Target: "happiness_score"
Source: "Economy (GDP per Capita)" → Target: "gdp_per_capita"
Source: "Health (Life Expectancy)" → Target: "health_life_expectancy"
```

---

### 3. life_expectancy
**Purpose**: Comprehensive health metrics and disease indicators
**Grain**: 1 row per (country, year)
**Primary Keys**: country, year
**Foreign Keys**: country → country_master.country

**Key Columns**:
- `country`: Country name
- `year`: Year of measurement
- `status`: Development status (Developed/Developing)
- `life_expectancy`: Average lifespan in years
- `adult_mortality`: Adult deaths per 1000
- `infant_deaths`: Number of infant deaths
- `under_five_deaths`: Child mortality under age 5
- `alcohol_consumption`: Liters per capita
- `health_expenditure_pct`: Healthcare spending as % of GDP
- `hepatitis_b_immunization`: Vaccination coverage %
- `measles_cases`: Disease incidence
- `bmi`: Average Body Mass Index
- `polio_immunization`, `diphtheria_immunization`: Vaccination rates
- `hiv_aids_prevalence`: HIV/AIDS rate
- `population`: Population count
- `gdp`: Gross Domestic Product
- `thinness_1_19_years`, `thinness_5_9_years`: Malnutrition indicators
- `income_composition`: HDI income component
- `schooling`: Average years of education

**Use Cases**:
- Public health analysis
- Disease tracking and prevention
- Healthcare system evaluation
- Correlation between health and economic development
- Immunization coverage monitoring

**Example Mappings**:
```
Source: "Life expectancy " → Target: "life_expectancy" (note trailing space)
Source: "Adult Mortality" → Target: "adult_mortality"
Source: "infant deaths" → Target: "infant_deaths"
Source: "Hepatitis B" → Target: "hepatitis_b_immunization"
Source: " BMI " → Target: "bmi" (note spaces)
```

---

### 4. world_energy
**Purpose**: Comprehensive energy production, consumption, and emissions
**Grain**: 1 row per (country, year)
**Primary Keys**: country, year
**Foreign Keys**: country → country_master.country

**Key Columns**:
- `country`: Country name
- `year`: Year of measurement
- `iso_code`: ISO country code
- `population`: Population
- `gdp`: GDP in USD

**Energy Sources**:
- `coal_consumption`, `coal_production`: Coal energy (TWh)
- `gas_consumption`, `gas_production`: Natural gas (TWh)
- `oil_consumption`, `oil_production`: Oil (TWh)
- `biofuel_consumption`: Biofuel energy (TWh)
- `hydro_consumption`: Hydroelectric (TWh)
- `nuclear_consumption`: Nuclear energy (TWh)
- `solar_consumption`: Solar energy (TWh)
- `wind_consumption`: Wind energy (TWh)

**Aggregated Metrics**:
- `fossil_fuel_consumption`: Total fossil fuels
- `renewables_consumption`: Total renewable energy
- `low_carbon_consumption`: Low-carbon sources
- `primary_energy_consumption`: Total energy

**Intensity & Efficiency**:
- `energy_per_capita`: Per-person consumption
- `energy_per_gdp`: Energy intensity of economy
- `carbon_intensity_elec`: Carbon per kWh

**Electricity**:
- `electricity_generation`: Total generation (TWh)
- `electricity_demand`: Total demand (TWh)

**Share Metrics** (all in %):
- `coal_share_energy`, `gas_share_energy`, `oil_share_energy`
- `fossil_share_energy`: Total fossil fuel share
- `renewables_share_energy`: Renewable energy share
- `low_carbon_share_energy`: Low-carbon share

**Environmental**:
- `greenhouse_gas_emissions`: Total GHG emissions (MT CO2e)

**Use Cases**:
- Energy policy analysis
- Climate change tracking
- Renewable energy transition monitoring
- Energy security assessment
- Carbon footprint analysis
- Sustainability reporting

**Example Mappings**:
```
Source: "coal_consumption" → Target: "coal_consumption"
Source: "renewables_consumption" → Target: "renewables_consumption"
Source: "greenhouse_gas_emissions" → Target: "greenhouse_gas_emissions"
```

---

### 5. population_stats
**Purpose**: Historical and projected population data
**Grain**: 1 row per country
**Primary Keys**: country
**Foreign Keys**: country → country_master.country

**Key Columns**:
- `rank`: Population ranking
- `country`: Country name
- `country_code`: CCA3 code
- `capital`: Capital city
- `continent`: Continent
- `population_2022`, `population_2020`, `population_2015`, `population_2010`, `population_2000`, `population_1990`, `population_1980`, `population_1970`: Historical population counts
- `area_sq_km`: Land area
- `density_per_sq_km`: Population density
- `growth_rate`: Annual growth rate (decimal)
- `world_population_percentage`: % of world population

**Use Cases**:
- Population trend analysis
- Demographic forecasting
- Urbanization studies
- Resource allocation planning
- Historical population comparisons

**Example Mappings**:
```
Source: "Country/Territory" → Target: "country"
Source: "2022 Population" → Target: "population_2022"
Source: "Growth Rate" → Target: "growth_rate"
Source: "Density (per km²)" → Target: "density_per_sq_km"
```

---

### 6. education_stats
**Purpose**: Educational indicators and World Bank metadata
**Grain**: 1 row per country
**Primary Keys**: country_code

**Key Columns**:
- `country_code`: Country code (primary key)
- `short_name`: Short country name
- `long_name`: Official name
- `region`: Geographic region
- `income_group`: World Bank income classification
- `currency_unit`: National currency
- `latest_population_census`: Census year
- `national_accounts_base_year`: Base year for accounts

**Use Cases**:
- Country metadata reference
- Income group analysis
- Regional grouping
- Currency reference

---

## Data Relationships

```
country_master (1) ─── (M) happiness_index
     │
     ├─── (M) life_expectancy
     │
     ├─── (M) world_energy
     │
     └─── (1) population_stats
```

All temporal fact tables can be joined to `country_master` via the `country` field.

## Column Name Aliases

The schemas include extensive alias definitions to handle variations in source data:

- **Country**: Country, Country/Territory, Short Name
- **Population**: Population, 2022 Population, 2020 Population
- **Life Expectancy**: Life expectancy, Life expectancy  (with trailing space)
- **BMI**: BMI,  BMI  (with spaces)
- **ISO Codes**: CCA3, iso_code, Country Code

## Unit Conversions

Several columns support automatic unit conversion:

- **Area**: square_miles ↔ square_kilometers (factor: 2.58999)
- **Energy**: TWh (terawatt-hours) standard
- **Population Density**: per sq mi ↔ per sq km

## Data Quality Notes

1. **Missing Values**: Many energy metrics have null values for certain countries/years
2. **Spelling Variations**: Country names may vary (e.g., "United States" vs "USA")
3. **Temporal Coverage**: Different datasets cover different year ranges
4. **Units**: Always check source units before mapping
5. **Trailing Spaces**: Some CSV headers have trailing spaces (handled by aliases)

## Integration with Mapping Engine

The schemas are automatically loaded by the `schemaRegistry` service and support:

1. **Automatic Column Matching**: Using aliases, keywords, and patterns
2. **Unit Conversion Detection**: Recognizes when unit conversion is needed
3. **Type Inference**: Suggests appropriate data types
4. **Quality Validation**: Checks ranges and allowed values
5. **Knowledge Graph Integration**: Builds semantic relationships

## Example Auto-Mapping Workflow

```typescript
// 1. Load world data CSV
const happinessData = loadCSV('2015.csv');

// 2. Schema registry automatically suggests: happiness_index
const targetSchema = schemaRegistry.getSchema('happiness_index');

// 3. Auto-mapping detects:
//    "Country" → happiness_index.country (alias match)
//    "Happiness Score" → happiness_index.happiness_score (fuzzy + keyword)
//    "Economy (GDP per Capita)" → happiness_index.gdp_per_capita (alias)

// 4. Knowledge graph adds relationships:
//    - happiness_index.country JOINS_ON country_master.country
//    - Concept: "happiness" relates to "quality_of_life"
```

## Usage in Application

1. **Upload CSV files** from `world_data/` folder
2. **Auto-detect schema** using smart matcher
3. **Review/edit mappings** in visual canvas
4. **Generate pipeline** with transformations
5. **Execute** to create unified table

## Golden Schema Benefits

✅ **Standardization**: Consistent column names and types across all world data
✅ **Reusability**: Same target schemas for multiple source files
✅ **Documentation**: Self-documenting with descriptions and metadata
✅ **Validation**: Built-in data quality rules
✅ **Automation**: Enables auto-mapping with high confidence
✅ **Integration**: Supports joins across different data domains

---

**Last Updated**: December 2025
**Schema Version**: 1.0
**Maintained By**: Schema Registry Service
