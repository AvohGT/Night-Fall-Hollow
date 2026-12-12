import { ArrowUpCircle, CheckCircle2, Flame, Hammer, Lock, Sparkles, Utensils, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import {
  COOKABLE_ITEM_ORDER,
  FOOD_PRIORITY_ORDER,
  FORGE_ITEM_ORDER,
  ITEM_DEFINITIONS,
  RESOURCE_LABELS,
  WORKBENCH_LEVEL_NAMES,
  type ItemDefinition,
} from '../../shared/recipes.ts';
import type { ItemId, PlayerInventory, ResourceType, StructureState } from '../../shared/types.ts';
import { soundEngine } from '../game/audio.ts';

interface CraftingModalProps {
  mode: 'forge' | 'cook';
  inventory: PlayerInventory;
  unlockedStage: number;
  workbenchLevel: number;
  targetStructureId: string | null;
  structures: StructureState[];
  equippedShield: ItemId | null;
  equippedArmor: ItemId | null;
  onClose: () => void;
  onCraftItem: (itemId: ItemId) => void;
  onCookItem: (itemId: ItemId, structureId?: string) => void;
  onInteractStructure: (structureId: string, action: 'upgrade_workbench' | 'collect_cooked') => void;
  onEquipItem: (itemId: ItemId) => void;
  onEquipGear: (itemId: ItemId) => void;
  onEatFood: (itemId: ItemId) => void;
}

type ForgeFilter = 'all' | 'weapons_tools' | 'defense' | 'boss';

const FORGE_FILTERS: Array<{ id: ForgeFilter; label: string }> = [
  { id: 'all', label: 'All Forging' },
  { id: 'weapons_tools', label: 'Tools & Weapons' },
  { id: 'defense', label: 'Armor & Defense' },
  { id: 'boss', label: 'Boss Altars' },
];

const SHORT_RESOURCE_NAMES: Record<ResourceType, string> = {
  wood: 'Timber',
  stone: 'Granite',
  fiber: 'Fiber',
  hide: 'Hide',
  coal: 'Coal',
  copper: 'Copper',
  iron: 'Iron',
  crystal: 'Cobalt',
};

const MINING_UNLOCK_LABEL: Record<number, string> = {
  1: 'Mines Granite/Coal',
  2: 'Mines Copper',
  3: 'Mines Iron',
  4: 'Mines Cobalt',
};

function getBossUnlockLabel(reqLevel: number): string {
  if (reqLevel === 2) return 'Defeat Briarwood Colossus';
  if (reqLevel === 3) return 'Defeat Ironclad Juggernaut';
  return 'Defeat Cobalt Overlord';
}

function getItemStatLine(def: ItemDefinition): string {
  if (def.category === 'summon') {
    return def.description;
  }
  if (def.category === 'shield') {
    return `${Math.round((def.defense ?? 0) * 100)}% Damage Block · Right-Click / G`;
  }
  if (def.category === 'armor') {
    return `${Math.round((def.defense ?? 0) * 100)}% Armor Reduction`;
  }
  if (def.category === 'food') {
    const parts = [`+${def.hungerRestore ?? 0} Hunger`];
    if ((def.healAmount ?? 0) > 0) parts.push(`+${def.healAmount} HP`);
    return parts.join(' · ');
  }
  if (def.id === 'medkit') {
    return 'Restores 55 HP';
  }
  if (def.id === 'torch') {
    return `${def.damage} DMG · Light Source`;
  }
  if (def.category === 'ammo') {
    return `Forges ${def.craftAmount}x`;
  }
  const parts: string[] = [];
  if (def.damage > 0) parts.push(`${def.damage} DMG`);
  if (def.range > 0) parts.push(`${def.range}m`);
  if (def.miningPower > 0 && MINING_UNLOCK_LABEL[def.miningPower]) {
    parts.push(MINING_UNLOCK_LABEL[def.miningPower]);
  }
  return parts.join(' · ');
}

export const CraftingModal: React.FC<CraftingModalProps> = ({
  mode,
  inventory,
  unlockedStage,
  workbenchLevel,
  targetStructureId,
  structures,
  equippedShield,
  equippedArmor,
  onClose,
  onCraftItem,
  onCookItem,
  onInteractStructure,
  onEquipItem,
  onEquipGear,
  onEatFood,
}) => {
  const [filter, setFilter] = useState<ForgeFilter>('all');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hearth =
    mode === 'cook'
      ? structures.find((s) => s.id === targetStructureId && !s.isBlueprint) ??
        structures.find((s) => s.type === 'campfire' && !s.isBlueprint) ??
        null
      : null;

  const forgeStructure =
    mode === 'forge'
      ? structures.find((s) => s.id === targetStructureId && !s.isBlueprint) ?? null
      : null;

  const activeBenchLevel = forgeStructure?.level ?? workbenchLevel ?? 1;
  const upgradeStones = inventory.items.upgrade_stone ?? 0;

  useEffect(() => {
    if (mode !== 'cook' || !hearth?.cooking) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, [mode, hearth?.cooking]);

  const canAfford = (
    cost: Partial<Record<ResourceType, number>>,
    itemCost?: Partial<Record<ItemId, number>>
  ) => {
    for (const [res, amt] of Object.entries(cost) as Array<[ResourceType, number]>) {
      if ((inventory.resources[res] ?? 0) < amt) return false;
    }
    if (itemCost) {
      for (const [itemId, amt] of Object.entries(itemCost) as Array<[ItemId, number]>) {
        if ((inventory.items[itemId] ?? 0) < amt) return false;
      }
    }
    return true;
  };

  const visibleForgeItems = FORGE_ITEM_ORDER.filter((id) => {
    const def = ITEM_DEFINITIONS[id];
    if (filter === 'all') return true;
    if (filter === 'weapons_tools') {
      return (
        def.category === 'tool' ||
        def.category === 'melee' ||
        def.category === 'ranged' ||
        def.category === 'ammo'
      );
    }
    if (filter === 'defense') {
      return def.category === 'shield' || def.category === 'armor' || def.category === 'consumable';
    }
    return def.category === 'summon';
  });

  // In Stone Hearth mode, show only cookable recipes for raw ingredients the player currently has
  const ownedCookableItems = COOKABLE_ITEM_ORDER.filter((id) => {
    const def = ITEM_DEFINITIONS[id];
    const reqIngredients = Object.keys(def.itemCost ?? {}) as ItemId[];
    if (reqIngredients.length === 0) return true;
    return reqIngredients.some((ingId) => (inventory.items[ingId] ?? 0) >= 1);
  });

  const activeCook = hearth?.cooking ?? null;
  const cookElapsed = activeCook ? Math.max(0, nowMs - activeCook.startedAt) : 0;
  const cookPct = activeCook
    ? Math.min(100, (cookElapsed / Math.max(1, activeCook.durationMs)) * 100)
    : 0;
  const cookSecsLeft = activeCook
    ? Math.max(0, Math.ceil((activeCook.durationMs - cookElapsed) / 1000))
    : 0;
  const cookReady = Boolean(activeCook && (activeCook.ready || cookElapsed >= activeCook.durationMs));

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-2.5 sm:p-4 bg-[rgba(6,9,13,0.74)]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[86vh] flex flex-col bg-[#10151c] border border-white/12 rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-white/10">
          <div className="flex items-center gap-2">
            {mode === 'forge' ? (
              <>
                <Hammer className="w-4 h-4 text-amber-400" />
                <h2 className="font-display text-lg font-bold text-slate-100">
                  {WORKBENCH_LEVEL_NAMES[activeBenchLevel] ?? 'Forge Workbench'}
                </h2>
              </>
            ) : (
              <>
                <Flame className="w-4 h-4 text-orange-400" />
                <h2 className="font-display text-lg font-bold text-slate-100">Stone Hearth</h2>
              </>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {mode === 'forge' && (
              <>
                {activeBenchLevel >= 4 ? (
                  <span className="inline-flex items-center gap-1 text-emerald-400 font-medium text-[11px]">
                    <Sparkles className="w-3 h-3" />
                    2x Ammo &amp; Meds
                  </span>
                ) : (
                  (forgeStructure?.id ?? targetStructureId) && (
                    <button
                      type="button"
                      disabled={upgradeStones <= 0}
                      onClick={() => {
                        const wbId = forgeStructure?.id ?? targetStructureId;
                        if (wbId) onInteractStructure(wbId, 'upgrade_workbench');
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-[11px] transition-colors whitespace-nowrap"
                    >
                      <ArrowUpCircle className="w-3.5 h-3.5" />
                      Upgrade Workbench (1 Stone)
                    </button>
                  )
                )}

                {upgradeStones > 0 && (
                  <span className="font-mono-num text-xs font-semibold text-amber-300">
                    Stones: {upgradeStones}
                  </span>
                )}
              </>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Compact Resource Strip */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 bg-[#0b0f14] border-b border-white/8 text-xs">
          {(Object.keys(RESOURCE_LABELS) as ResourceType[]).map((res) => {
            const qty = inventory.resources[res] ?? 0;
            return (
              <div key={res} className="flex items-center gap-1.5">
                <span className="text-slate-400 text-[11px]">{SHORT_RESOURCE_NAMES[res]}</span>
                <span
                  className={`font-mono-num font-semibold ${
                    qty > 0 ? 'text-slate-100' : 'text-slate-600'
                  }`}
                >
                  {qty}
                </span>
              </div>
            );
          })}
        </div>

        {/* Forge Filter Tabs */}
        {mode === 'forge' && (
          <div className="flex items-center gap-1 px-4 py-2 bg-[#0e131a] border-b border-white/8 overflow-x-auto">
            {FORGE_FILTERS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  filter === opt.id
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white hover:bg-white/8'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {/* Stone Hearth Live Cooking Banner & Pantry */}
        {mode === 'cook' && (
          <div className="px-4 py-3 bg-[#0e131a] border-b border-white/8 space-y-2.5 text-xs">
            {activeCook && hearth ? (
              <div className="bg-[#181310] border border-orange-400/35 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1.5 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-orange-200 flex items-center gap-1.5">
                      <Flame className="w-4 h-4 text-orange-400" />
                      {cookReady
                        ? `${ITEM_DEFINITIONS[activeCook.recipeId].name} is Ready!`
                        : `Cooking ${ITEM_DEFINITIONS[activeCook.recipeId].name}...`}
                    </span>
                    <span className="font-mono-num text-[11px] text-orange-300">
                      {cookReady ? 'Ready' : `${cookSecsLeft}s`}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-150 ${
                        cookReady ? 'bg-emerald-400' : 'bg-orange-400'
                      }`}
                      style={{ width: `${cookReady ? 100 : cookPct}%` }}
                    />
                  </div>
                </div>

                {cookReady && (
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playEat();
                      onInteractStructure(hearth.id, 'collect_cooked');
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors shrink-0"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Collect Cooked Food
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-300 font-medium">
                  <Flame className="w-4 h-4 text-orange-400" />
                  <span>Stone Hearth lit — select raw food below to roast (10s)</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {FOOD_PRIORITY_ORDER.filter((fid) => (inventory.items[fid] ?? 0) > 0).map(
                    (fid) => {
                      const fDef = ITEM_DEFINITIONS[fid];
                      const qty = inventory.items[fid] ?? 0;
                      return (
                        <button
                          key={fid}
                          type="button"
                          onClick={() => {
                            soundEngine.playEat();
                            onEatFood(fid);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/28 border border-emerald-400/35 text-emerald-200 text-[11px] font-medium transition-colors"
                        >
                          <Utensils className="w-3 h-3" />
                          Eat {fDef.name} (×{qty})
                        </button>
                      );
                    }
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Grid Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 content-start">
          {mode === 'forge' ? (
            visibleForgeItems.map((id) => {
              const def = ITEM_DEFINITIONS[id];
              const affordable = canAfford(def.cost, def.itemCost);
              const reqLevel = def.requiredWorkbenchLevel ?? 1;
              const bossLocked = reqLevel > unlockedStage;
              const benchLocked = !bossLocked && activeBenchLevel < reqLevel;
              const locked = bossLocked || benchLocked;
              const lockLabel = bossLocked ? getBossUnlockLabel(reqLevel) : 'Upgrade Workbench';

              const owned = inventory.items[id] ?? 0;
              const isSummon = def.category === 'summon';
              const isGear = def.category === 'shield' || def.category === 'armor';
              const isEquipped = equippedShield === id || equippedArmor === id;
              const statLine = getItemStatLine(def);

              return (
                <div
                  key={id}
                  className={`flex flex-col justify-between gap-2.5 p-3 rounded-lg border ${
                    locked
                      ? 'bg-[#12161d] border-white/6 opacity-75'
                      : isSummon
                        ? 'bg-[#171522] border-amber-400/25'
                        : isEquipped
                          ? 'bg-[#121e1a] border-emerald-400/35'
                          : 'bg-[#151b23] border-white/8'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-100 truncate">{def.name}</h3>
                      <span
                        className={`font-mono-num text-[11px] shrink-0 ${
                          owned > 0 ? 'text-emerald-400 font-medium' : 'text-slate-500'
                        }`}
                      >
                        {owned > 0 ? `×${owned}` : def.category === 'summon' ? 'Altar' : 'Forge'}
                      </span>
                    </div>

                    {statLine && (
                      <div className="text-[11px] text-slate-400 line-clamp-2">{statLine}</div>
                    )}

                    <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 pt-1 text-[11px] font-mono-num">
                      {(Object.entries(def.cost) as Array<[ResourceType, number]>).map(
                        ([res, amt]) => {
                          const have = inventory.resources[res] ?? 0;
                          const ok = have >= amt;
                          return (
                            <span
                              key={res}
                              className={ok ? 'text-slate-300' : 'text-rose-400'}
                            >
                              {SHORT_RESOURCE_NAMES[res]} {ok ? amt : `${have}/${amt}`}
                            </span>
                          );
                        }
                      )}
                      {def.itemCost &&
                        (Object.entries(def.itemCost) as Array<[ItemId, number]>).map(
                          ([itemId, amt]) => {
                            const have = inventory.items[itemId] ?? 0;
                            const ok = have >= amt;
                            return (
                              <span
                                key={itemId}
                                className={ok ? 'text-amber-300 font-semibold' : 'text-rose-400'}
                              >
                                {ITEM_DEFINITIONS[itemId].name} {ok ? amt : `${have}/${amt}`}
                              </span>
                            );
                          }
                        )}
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-white/6">
                    {owned > 0 && isGear && (
                      <button
                        type="button"
                        disabled={isEquipped}
                        onClick={() => {
                          soundEngine.playUiClick();
                          onEquipGear(id);
                        }}
                        className={`px-2.5 py-1.5 rounded-md border font-medium text-xs transition-colors ${
                          isEquipped
                            ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                            : 'bg-slate-800 hover:bg-slate-700 border-white/10 text-slate-200'
                        }`}
                      >
                        {isEquipped ? 'Equipped' : 'Equip'}
                      </button>
                    )}
                    {owned > 0 && !isGear && def.category !== 'ammo' && def.category !== 'relic' && (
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
                      disabled={locked || !affordable}
                      onClick={() => {
                        soundEngine.playCraft();
                        onCraftItem(id);
                      }}
                      className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap"
                    >
                      {locked && <Lock className="w-3 h-3 shrink-0" />}
                      {locked ? lockLabel : 'Forge'}
                    </button>
                  </div>
                </div>
              );
            })
          ) : ownedCookableItems.length === 0 ? (
            <div className="sm:col-span-2 lg:col-span-3 p-6 rounded-xl bg-[#151b23] border border-white/8 text-center text-xs text-slate-400">
              No raw food ingredients in your pack. Hunt wildlife or cast a fishing rod in water to gather Raw Meat or Raw Fish.
            </div>
          ) : (
            ownedCookableItems.map((id) => {
              const def = ITEM_DEFINITIONS[id];
              const affordable = canAfford(def.cost, def.itemCost);
              const owned = inventory.items[id] ?? 0;
              const statLine = getItemStatLine(def);
              const busy = Boolean(activeCook);

              return (
                <div
                  key={id}
                  className="flex flex-col justify-between gap-2.5 p-3 rounded-lg bg-[#171514] border border-orange-400/20"
                >
                  <div className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-100 truncate">{def.name}</h3>
                      <span
                        className={`font-mono-num text-[11px] shrink-0 ${
                          owned > 0 ? 'text-emerald-400 font-medium' : 'text-slate-500'
                        }`}
                      >
                        {owned > 0 ? `×${owned}` : '10s Cook'}
                      </span>
                    </div>

                    {statLine && (
                      <div className="text-[11px] font-mono-num text-orange-300/90 truncate">
                        {statLine}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 pt-1 text-[11px] font-mono-num">
                      {(Object.entries(def.cost) as Array<[ResourceType, number]>).map(
                        ([res, amt]) => {
                          const have = inventory.resources[res] ?? 0;
                          const ok = have >= amt;
                          return (
                            <span key={res} className={ok ? 'text-slate-300' : 'text-rose-400'}>
                              {SHORT_RESOURCE_NAMES[res]} {ok ? amt : `${have}/${amt}`}
                            </span>
                          );
                        }
                      )}
                      {def.itemCost &&
                        (Object.entries(def.itemCost) as Array<[ItemId, number]>).map(
                          ([ingId, amt]) => {
                            const have = inventory.items[ingId] ?? 0;
                            const ok = have >= amt;
                            return (
                              <span
                                key={ingId}
                                className={ok ? 'text-amber-200' : 'text-rose-400'}
                              >
                                {ITEM_DEFINITIONS[ingId].name} {ok ? amt : `${have}/${amt}`}
                              </span>
                            );
                          }
                        )}
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-white/6">
                    {owned > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.playEat();
                          onEatFood(id);
                        }}
                        className="px-2.5 py-1.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/35 text-emerald-200 font-medium text-xs transition-colors"
                      >
                        Eat
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy || !affordable}
                      onClick={() => {
                        soundEngine.playCook();
                        onCookItem(id, hearth?.id ?? targetStructureId ?? undefined);
                      }}
                      className="flex-1 sm:flex-initial px-3 py-1.5 rounded-md bg-orange-500 hover:bg-orange-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap"
                    >
                      {busy ? 'Hearth Busy' : 'Cook (10s)'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
