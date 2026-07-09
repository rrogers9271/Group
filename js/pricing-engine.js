/**
 * Additive Manufacturing Pricing Engine - Core Calculation Logic
 */

const PricingEngine = (() => {

  const MATERIAL_PRESETS = {
    FDM: [
      { name: 'PLA',         costPerKg: 22,  unit: 'g' },
      { name: 'ABS',         costPerKg: 24,  unit: 'g' },
      { name: 'PETG',        costPerKg: 26,  unit: 'g' },
      { name: 'TPU',         costPerKg: 38,  unit: 'g' },
      { name: 'Nylon PA12',  costPerKg: 55,  unit: 'g' },
      { name: 'Nylon PA6',   costPerKg: 48,  unit: 'g' },
      { name: 'PC',          costPerKg: 65,  unit: 'g' },
      { name: 'ASA',         costPerKg: 32,  unit: 'g' },
      { name: 'HIPS',        costPerKg: 28,  unit: 'g' },
      { name: 'CF-PLA',      costPerKg: 45,  unit: 'g' },
      { name: 'CF-PETG',     costPerKg: 50,  unit: 'g' },
      { name: 'Custom',      costPerKg: 0,   unit: 'g' },
    ],
    FDM_SUPPORT: [
      { name: 'PVA',                costPerKg: 75, unit: 'g' },
      { name: 'HIPS',               costPerKg: 28, unit: 'g' },
      { name: 'Breakaway (matched)',costPerKg: null,unit: 'g' }, // cost copied from primary
      { name: 'None',               costPerKg: 0,  unit: 'g' },
      { name: 'Custom',             costPerKg: 0,  unit: 'g' },
    ],
    SLA: [
      { name: 'Standard Resin',    costPerL: 45,  unit: 'mL' },
      { name: 'Tough Resin',       costPerL: 70,  unit: 'mL' },
      { name: 'Flexible Resin',    costPerL: 90,  unit: 'mL' },
      { name: 'Castable Resin',    costPerL: 65,  unit: 'mL' },
      { name: 'ABS-Like Resin',    costPerL: 55,  unit: 'mL' },
      { name: 'Dental Resin',      costPerL: 250, unit: 'mL' },
      { name: 'Water-Wash Resin',  costPerL: 48,  unit: 'mL' },
      { name: 'Custom',            costPerL: 0,   unit: 'mL' },
    ],
    SLS: [
      { name: 'Nylon PA12',  costPerKg: 80,  unit: 'g' },
      { name: 'Nylon PA11',  costPerKg: 95,  unit: 'g' },
      { name: 'TPU Powder',  costPerKg: 120, unit: 'g' },
      { name: 'PP Powder',   costPerKg: 110, unit: 'g' },
      { name: 'Custom',      costPerKg: 0,   unit: 'g' },
    ],
    Metal: [
      { name: 'SS 316L',       costPerKg: 600,  unit: 'g' },
      { name: 'SS 17-4PH',     costPerKg: 650,  unit: 'g' },
      { name: 'Ti-6Al-4V',     costPerKg: 1200, unit: 'g' },
      { name: 'AlSi10Mg',      costPerKg: 400,  unit: 'g' },
      { name: 'Inconel 625',   costPerKg: 900,  unit: 'g' },
      { name: 'Cobalt Chrome', costPerKg: 950,  unit: 'g' },
      { name: 'Custom',        costPerKg: 0,    unit: 'g' },
    ],
  };

  // Normalize preset cost to cost-per-base-unit (per g or per mL)
  function presetCostPerUnit(preset) {
    if (preset.costPerKg != null) return preset.costPerKg / 1000;
    if (preset.costPerL  != null) return preset.costPerL  / 1000;
    return 0;
  }

  // Convert user-entered cost to cost-per-base-unit
  function normalizeCost(cost, costUnit) {
    const c = parseFloat(cost) || 0;
    switch (costUnit) {
      case 'per_kg': return c / 1000;
      case 'per_lb': return c / 453.592;
      case 'per_L':  return c / 1000;
      case 'per_g':
      case 'per_mL':
      default:       return c;
    }
  }

  function calcMaterialCost(mat, primaryCostPerUnit) {
    if (!mat || !mat.enabled) return 0;
    const qty = parseFloat(mat.quantity) || 0;
    // Special case: breakaway support uses same cost as primary material
    if (mat.isBreakaway && primaryCostPerUnit != null) {
      return qty * primaryCostPerUnit;
    }
    const cpUnit = normalizeCost(mat.cost, mat.costUnit);
    return qty * cpUnit;
  }

  function getAmortizationPerHour(machine) {
    const purchase     = parseFloat(machine.purchasePrice)     || 0;
    const installation = parseFloat(machine.installationCost)  || 0;
    const residual     = parseFloat(machine.residualValue)     || 0;
    const lifespan     = parseFloat(machine.expectedLifespanHours) || 1;
    return (purchase + installation - residual) / lifespan;
  }

  function getActualMaintenanceCostTotal(machine) {
    if (!machine.maintenanceLog || machine.maintenanceLog.length === 0) return null;
    return machine.maintenanceLog.reduce((sum, e) => sum + (parseFloat(e.cost) || 0), 0);
  }

  function getMaintenancePerHour(machine) {
    const totalActual = getActualMaintenanceCostTotal(machine);
    const hoursUsed   = parseFloat(machine.hoursUsed) || 0;

    if (totalActual != null && hoursUsed > 0) {
      return totalActual / hoursUsed;
    }
    // Fall back to budgeted annual maintenance
    const annualBudget  = parseFloat(machine.annualMaintenanceBudget) || 0;
    const annualHours   = parseFloat(machine.annualOperatingHours)    || 2000;
    return annualBudget / annualHours;
  }

  function calculate(quoteData, machine) {
    const amortPerHour = getAmortizationPerHour(machine);
    const maintPerHour = getMaintenancePerHour(machine);
    const machineOverheadPerHour = amortPerHour + maintPerHour;

    const primaryCpUnit = normalizeCost(quoteData.primaryMaterial.cost, quoteData.primaryMaterial.costUnit);
    const primaryMatCost  = calcMaterialCost(quoteData.primaryMaterial, null);
    const supportMatCost  = calcMaterialCost(quoteData.supportMaterial, primaryCpUnit);
    const totalMaterialCost = primaryMatCost + supportMatCost;

    const runTime  = parseFloat(quoteData.machineRunTime)      || 0;
    const setup    = parseFloat(quoteData.setupTime)           || 0;
    const postProc = parseFloat(quoteData.postProcessingTime)  || 0;
    const opRate   = parseFloat(machine.operatorRate)          || 0;

    const amortizationCost  = amortPerHour * runTime;
    const maintenanceCost   = maintPerHour * runTime;
    const machineCost       = machineOverheadPerHour * runTime;

    const elecRate  = parseFloat(quoteData.electricityRate) || 0;
    const powerKw   = parseFloat(machine.powerConsumptionKw) || 0;
    const energyCost = powerKw * runTime * elecRate;

    const setupLaborCost    = setup    * opRate;
    const postProcLaborCost = postProc * opRate;
    const totalLaborCost    = setupLaborCost + postProcLaborCost;

    const shippingCost = parseFloat(quoteData.shippingCost) || 0;
    const miscCost     = parseFloat(quoteData.miscCost)     || 0;

    const subtotal     = totalMaterialCost + machineCost + energyCost + totalLaborCost + shippingCost + miscCost;
    const overheadPct  = parseFloat(quoteData.overheadPercent) || 0;
    const overheadCost = subtotal * (overheadPct / 100);
    const totalCost    = subtotal + overheadCost;

    const marginPct    = parseFloat(quoteData.profitMarginPercent) || 0;
    const sellingPrice = marginPct < 100 ? totalCost / (1 - marginPct / 100) : totalCost;
    const profit       = sellingPrice - totalCost;

    return {
      primaryMaterialCost: primaryMatCost,
      supportMaterialCost: supportMatCost,
      totalMaterialCost,
      amortizationCost,
      maintenanceCost,
      machineCost,
      energyCost,
      setupLaborCost,
      postProcLaborCost,
      totalLaborCost,
      shippingCost,
      miscCost,
      subtotal,
      overheadCost,
      totalCost,
      sellingPrice,
      profit,
      profitMarginActual: sellingPrice > 0 ? (profit / sellingPrice) * 100 : 0,
      amortPerHour,
      maintPerHour,
      machineOverheadPerHour,
    };
  }

  function fmt(n) {
    return '$' + (parseFloat(n) || 0).toFixed(2);
  }

  function fmtHr(n) {
    return (parseFloat(n) || 0).toFixed(4);
  }

  return {
    MATERIAL_PRESETS,
    presetCostPerUnit,
    normalizeCost,
    getAmortizationPerHour,
    getMaintenancePerHour,
    getActualMaintenanceCostTotal,
    calculate,
    fmt,
    fmtHr,
  };
})();
