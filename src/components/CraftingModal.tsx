import { ArrowUpCircle, Hammer, Shield, Sparkles, X } from 'lucide-react';
import React, { useState } from 'react';
import {
  BUILDABLE_STRUCTURE_ORDER,
  CRAFTABLE_ITEM_ORDER,
  ITEM_DEFINITIONS,
  RESOURCE_LABELS,
  STRUCTURE_DEFINITIONS,
  TIER_LABELS,
  WORKBENCH_LEVEL_NAMES,
  type ProgressionTier,
} from '../../shared/recipes.ts';
import type { ItemId, PlayerInventory, ResourceType, StructureType } from '../../shared/types.ts';

interface CraftingModalProps {
  initialTab: 'craft' | 'build';
  inventory: PlayerInventory;
  nearWorkbench: boolean;
  workbenchLevel: number;
  nearestWorkbenchId: string | null;
  onClose: () => void;
  onCraftItem: (itemId: ItemId) => void;
  onEquipItem: (itemId: ItemId) => void;
  onSelectBuild: (structureType: StructureType) => void;
  onUpgradeWorkbench: (workbenchId: string) => void;
}

const TIER_BADGE_CLASSES: Record<ProgressionTier, string> = {
  0: 'bg-slate-800 border-white/10 text-slate-300',
  1: 'bg-amber-900/40 border-amber-500/35 text-amber-300',
  2: 'bg-slate-700/50 border-slate-400/35 text-slate-200',
  3: 'bg-orange-950/60 border-orange-400/40 text-orange-300',
  4: 'bg-zinc-800 border-slate-300/40 text-slate-100',
  5: 'bg-sky-950/60 border-sky-400/45 text-sky-300',
};

const PROGRESSION_STEPS = [
  { tier: 1 as ProgressionTier, label: 'Wood Tools', goal: 'Gather wood & fiber by hand' },
  { tier: 2 as ProgressionTier, label: 'Stone Tools', goal: 'Mine granite boulders' },
  { tier: 3 as ProgressionTier, label: 'Copper Gear', goal: 'Mine cavern copper ore' },
  { tier: 4 as ProgressionTier, label: 'Iron & Bench', goal: 'Mine iron & build Forge Bench' },
  { tier: 5 as ProgressionTier, label: 'Cobalt Tech', goal: 'Extract deep cobalt crystals' },
];

export const CraftingModal: React.FC<CraftingModalProps> = ({
  initialTab,
  inventory,
  nearWorkbench,
  workbenchLevel,
  nearestWorkbenchId,
  onClose,
  onCraftItem,
  onEquipItem,
  onSelectBuild,
  onUpgradeWorkbench,
}) => {
  const [tab, setTab] = useState<'craft' | 'build'>(initialTab);
  const [tierFilter, setTierFilter] = useState<'all' | ProgressionTier>('all');
  const upgradeStones = inventory.items.upgrade_stone ?? 0;

  const canAfford = (cost: Partial<Record<ResourceType, number>>) => {
    for (const [res, amt] of Object.entries(cost) as Array<[ResourceType, number]>) {
      if ((inventory.resources[res] ?? 0) < amt) return false;
    }
    return true;
  };

  // Compute current highest unlocked progression tier from owned tools/weapons
  let currentTier: ProgressionTier = 0;
  for (const [id, count] of Object.entries(inventory.items) as Array<[ItemId, number]>) {
    if ((count ?? 0) > 0 && ITEM_DEFINITIONS[id]) {
      if (ITEM_DEFINITIONS[id].tier > currentTier) {
        currentTier = ITEM_DEFINITIONS[id].tier;
      }
    }
  }

  const visibleItems = CRAFTABLE_ITEM_ORDER.filter((id) =>
    tierFilter === 'all' ? true : ITEM_DEFINITIONS[id].tier === tierFilter
  );

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[rgba(6,9,13,0.72)]">
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col bg-[#11161d] border border-white/12 rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#0b0f14] rounded-lg border border-white/8">
              <button
                type="button"
                onClick={() => setTab('craft')}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  tab === 'craft'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Shield className="w-3.5 h-3.5" />
                Weapons &amp; Gear
              </button>
              <button
                type="button"
                onClick={() => setTab('build')}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  tab === 'build'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Hammer className="w-3.5 h-3.5" />
                House &amp; Defenses
              </button>
            </div>
            <span className="text-xs text-slate-400 hidden sm:inline">
              {nearWorkbench && workbenchLevel > 0
                ? `${WORKBENCH_LEVEL_NAMES[workbenchLevel] ?? `Lv. ${workbenchLevel}`} active`
                : 'Build a Forge Workbench to craft Copper, Iron, Cobalt & Boss Totems'}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Resource Strip */}
        <div className="grid grid-cols-4 sm:grid-cols-7 gap-2 px-6 py-3 bg-[#0d1218] border-b border-white/8">
          {(Object.keys(RESOURCE_LABELS) as ResourceType[]).map((res) => (
            <div key={res} className="flex flex-col">
              <span className="text-[11px] text-slate-400">{RESOURCE_LABELS[res].name}</span>
              <span className="font-mono-num text-sm font-semibold text-slate-100">
                {inventory.resources[res] ?? 0}
              </span>
            </div>
          ))}
        </div>

        {/* Progressive Tier Roadmap, Workbench Upgrade Banner & Filter */}
        {tab === 'craft' && (
          <div className="px-6 py-3 bg-[#0f141b] border-b border-white/8 space-y-2.5">
            {/* Forge Workbench Level & Upgrade Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#151c26] border border-white/10">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-slate-100">
                  {workbenchLevel > 0
                    ? WORKBENCH_LEVEL_NAMES[workbenchLevel] ?? `Forge Workbench Lv. ${workbenchLevel}`
                    : 'No Forge Workbench Nearby'}
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-300 font-mono-num text-[11px] font-semibold">
                  Upgrade Stones: {upgradeStones}
                </span>
                {workbenchLevel >= 4 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[11px] font-semibold">
                    <Sparkles className="w-3 h-3" />
                    2x Ammo &amp; Medkits
                  </span>
                )}
              </div>

              {workbenchLevel > 0 && workbenchLevel < 4 && nearestWorkbenchId ? (
                <button
                  type="button"
                  disabled={upgradeStones <= 0}
                  onClick={() => onUpgradeWorkbench(nearestWorkbenchId)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs transition-colors"
                >
                  <ArrowUpCircle className="w-3.5 h-3.5" />
                  Upgrade to Lv. {workbenchLevel + 1} (1 Stone)
                </button>
              ) : (
                <span className="text-[11px] text-slate-400">
                  {workbenchLevel === 0
                    ? 'Place a Forge Workbench (Build tab) & defeat Tiered Bosses for Upgrade Stones'
                    : 'Workbench upgraded to maximum Apex Masterwork'}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {PROGRESSION_STEPS.map((step, idx) => {
                const reached = currentTier >= step.tier;
                const isNext = currentTier + 1 === step.tier;
                return (
                  <button
                    key={step.tier}
                    type="button"
                    onClick={() => setTierFilter(tierFilter === step.tier ? 'all' : step.tier)}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] transition-colors ${
                      tierFilter === step.tier
                        ? 'bg-amber-500 border-amber-400 text-slate-950 font-bold'
                        : reached
                          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300 font-semibold'
                          : isNext
                            ? 'bg-sky-500/15 border-sky-400/45 text-sky-200 font-semibold'
                            : 'bg-[#161c25] border-white/8 text-slate-400'
                    }`}
                  >
                    <span>{idx + 1}. {step.label}</span>
                  </button>
                );
              })}
              {tierFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setTierFilter('all')}
                  className="px-2 py-1 text-[11px] text-slate-300 hover:text-white underline"
                >
                  Show All
                </button>
              )}
            </div>
            <div className="text-[11px] text-slate-400">
              {currentTier < 5
                ? `Next Tier (${TIER_LABELS[(currentTier + 1) as ProgressionTier]}): ${PROGRESSION_STEPS[currentTier]?.goal}.`
                : 'Craft & place Boss Summon Idols to earn Upgrade Stones and reach Workbench Lv. 4!'}
            </div>
          </div>
        )}

        {/* Content List */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 md:grid-cols-2 gap-3">
          {tab === 'craft'
            ? visibleItems.map((id) => {
                const def = ITEM_DEFINITIONS[id];
                const affordable = canAfford(def.cost);
                const reqLevel = def.requiredWorkbenchLevel ?? (def.requiresWorkbench ? 1 : 0);
                const blockedByBench = reqLevel > 0 && workbenchLevel < reqLevel;
                const owned = inventory.items[id] ?? 0;
                const isSummon = def.category === 'summon';

                return (
                  <div
                    key={id}
                    className={`flex flex-col justify-between gap-3 p-4 rounded-lg border ${
                      isSummon
                        ? 'bg-[#1a1826] border-amber-400/25'
                        : 'bg-[#161c25] border-white/8'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <h3 className="text-sm font-semibold text-slate-100 truncate">{def.name}</h3>
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold shrink-0 ${TIER_BADGE_CLASSES[def.tier]}`}
                          >
                            {def.tierLabel}
                          </span>
                        </div>
                        <span className="font-mono-num text-xs text-slate-400 shrink-0">
                          {owned > 0 ? `Owned: ${owned}` : isSummon ? 'Boss Summon' : def.category}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mb-2.5">{def.description}</p>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                        {(Object.entries(def.cost) as Array<[ResourceType, number]>).map(([res, amt]) => {
                          const have = inventory.resources[res] ?? 0;
                          return (
                            <span
                              key={res}
                              className={`font-mono-num ${have >= amt ? 'text-slate-200' : 'text-rose-400'}`}
                            >
                              {RESOURCE_LABELS[res].name}: {have}/{amt}
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-white/6 gap-2">
                      <span className="text-xs text-slate-400 font-mono-num">
                        {isSummon
                          ? `Summons Tier ${def.summonsBossTier} Boss`
                          : def.damage > 0
                            ? `${def.damage} DMG · ${def.range}m`
                            : 'Utility / Ammo'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {owned > 0 && def.category !== 'ammo' && def.category !== 'relic' && (
                          <button
                            type="button"
                            onClick={() => onEquipItem(id)}
                            className="px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-white/10 text-slate-200 font-medium text-xs transition-colors"
                          >
                            Equip
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!affordable || blockedByBench}
                          onClick={() => onCraftItem(id)}
                          className="px-3.5 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap"
                        >
                          {blockedByBench ? `Needs Bench Lv. ${reqLevel}` : 'Craft'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            : BUILDABLE_STRUCTURE_ORDER.map((type) => {
                const def = STRUCTURE_DEFINITIONS[type];
                const affordable = canAfford(def.cost);

                return (
                  <div
                    key={type}
                    className="flex flex-col justify-between gap-3 p-4 rounded-lg bg-[#161c25] border border-white/8"
                  >
                    <div>
                      <div className="flex items-baseline justify-between gap-2 mb-1">
                        <h3 className="text-sm font-semibold text-slate-100">{def.name}</h3>
                        <span className="font-mono-num text-xs text-slate-400">{def.maxHp} HP</span>
                      </div>
                      <p className="text-xs text-slate-400 mb-2.5">{def.description}</p>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                        {(Object.entries(def.cost) as Array<[ResourceType, number]>).map(([res, amt]) => {
                          const have = inventory.resources[res] ?? 0;
                          return (
                            <span
                              key={res}
                              className={`font-mono-num ${have >= amt ? 'text-slate-200' : 'text-rose-400'}`}
                            >
                              {RESOURCE_LABELS[res].name}: {have}/{amt}
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-white/6">
                      <span className="text-xs text-slate-400">Rotate with R when placing</span>
                      <button
                        type="button"
                        disabled={!affordable}
                        onClick={() => onSelectBuild(type)}
                        className="px-3.5 py-1.5 rounded-md bg-sky-500 hover:bg-sky-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap"
                      >
                        Place Blueprint
                      </button>
                    </div>
                  </div>
                );
              })}
        </div>
      </div>
    </div>
  );
};
