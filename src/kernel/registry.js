// Substrate Module Registry: The Modular System Tree
// Manages the tree of installable business modules, dependency validation, and per-company activation.

export class ModuleRegistry {
  constructor() {
    this.modules = new Map();
  }

  register(mod) {
    if (!mod?.id || !mod?.name) {
      throw new Error('Module must define id and name');
    }
    this.modules.set(mod.id, {
      id: mod.id,
      name: mod.name,
      category: mod.category || 'core',
      replaces: mod.replaces || [],
      requires: mod.requires || [],
      description: mod.description || '',
      wire: mod.wire || (() => {}),
    });
  }

  wireAll(bus) {
    for (const mod of this.modules.values()) {
      mod.wire(bus);
    }
  }

  listCatalog(company = null) {
    const activeSet = new Set(company?.installedModules || []);
    return [...this.modules.values()].map((m) => ({
      id: m.id,
      name: m.name,
      category: m.category,
      replaces: m.replaces,
      requires: m.requires,
      description: m.description,
      installed: company ? activeSet.has(m.id) : false,
    }));
  }

  isInstalled(company, moduleId) {
    return Array.isArray(company?.installedModules) && company.installedModules.includes(moduleId);
  }

  install(company, moduleId) {
    const mod = this.modules.get(moduleId);
    if (!mod) throw new Error(`Unknown module: ${moduleId}`);

    const installed = new Set(company.installedModules || []);
    const autoInstalled = [];

    const addWithDeps = (id) => {
      if (installed.has(id)) return;
      const target = this.modules.get(id);
      if (!target) throw new Error(`Missing dependency module: ${id}`);
      for (const dep of target.requires) {
        addWithDeps(dep);
      }
      installed.add(id);
      autoInstalled.push(id);
    };

    addWithDeps(moduleId);
    company.installedModules = [...installed];
    return { installed: company.installedModules, added: autoInstalled };
  }

  uninstall(company, moduleId) {
    if (!this.modules.has(moduleId)) throw new Error(`Unknown module: ${moduleId}`);
    const current = new Set(company.installedModules || []);
    if (!current.has(moduleId)) {
      return { installed: [...current], removed: [] };
    }

    // Check if any currently installed module requires this module
    const dependents = [];
    for (const id of current) {
      const m = this.modules.get(id);
      if (m && m.requires.includes(moduleId)) {
        dependents.push(id);
      }
    }

    if (dependents.length > 0) {
      throw new Error(`Cannot uninstall "${moduleId}" while required by: ${dependents.join(', ')}`);
    }

    current.delete(moduleId);
    company.installedModules = [...current];
    return { installed: company.installedModules, removed: [moduleId] };
  }
}
