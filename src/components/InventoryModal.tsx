import { Backpack, Hammer, Shield, ShieldCheck, Utensils, X } from 'lucide-react';
import React, { useState } from 'react';
import {
  ITEM_DEFINITIONS,
  POCKET_CRAFT_ORDER,
  RESOURCE_LABELS,
  STRUCTURE_DEFINITIONS,
  type ItemDefinition,
} from '../../shared/recipes.ts';
import type { HotbarEntry, ItemId, PlayerInventory, ResourceType } from '../../shared/types.ts';
import { soundEngine } from '../game/audio.ts';

interface InventoryModalProps {
  initialCraftOpen?: boolean;
  playerName: string;
  playerColor: string;
  inventory: PlayerInventory;
  hotbar: HotbarEntry[];
  activeIndex: number;
  equippedShield: ItemId | null;
  equippedArmor: ItemId | null;
  onClose: () => void;
  onSelectSlot: (idx: number) => void;
  onAssignSlot: (idx: number, entry: HotbarEntry) => void;
  onEquipGear: (itemId: ItemId) => void;
  onEatFood: (itemId: ItemId) => void;
  onUseMedkit: () => void;
  onCraftItem: (itemId: ItemId) => void;
}

const SHORT_RES: Record<ResourceType, string> = {
  wood: 'Timber',
  stone: 'Granite',
  fiber: 'Fiber',
  hide: 'Hide',
  coal: 'Coal',
  copper: 'Copper',
  iron: 'Iron',
  crystal: 'Cobalt',
};

const ARMOR_COLORS: Record<string, { main: string; trim: string; helm: string }> = {
  armor_leather: { main: '#78350f', trim: '#a16207', helm: '#92400e' },
  armor_copper: { main: '#c25924', trim: '#fb923c', helm: '#ea7b3c' },
  armor_iron: { main: '#94a3b8', trim: '#e2e8f0', helm: '#cbd5e1' },
  armor_cobalt: { main: '#0284c7', trim: '#7dd3fc', helm: '#38bdf8' },
};

function getHotbarDisplayName(entry: HotbarEntry): string {
  if (entry.kind === 'item') {
    return ITEM_DEFINITIONS[entry.id]?.name ?? entry.id;
  }
  return STRUCTURE_DEFINITIONS[entry.type]?.name ?? entry.type;
}

function getItemSummary(def: ItemDefinition): string {
  if (def.category === 'blueprint') return 'Place hologram & fill on site';
  if (def.category === 'armor') return `${Math.round((def.defense ?? 0) * 100)}% Damage Reduction`;
  if (def.category === 'shield') return `${Math.round((def.defense ?? 0) * 100)}% Block`;
  if (def.category === 'food') {
    const parts = [`+${def.hungerRestore ?? 0} Hunger`];
    if ((def.healAmount ?? 0) > 0) parts.push(`+${def.healAmount} HP`);
    return parts.join(' · ');
  }
  if (def.category === 'summon') return 'Boss Summon Altar';
  if (def.id === 'medkit') return 'Restores 55 HP';
  if (def.id === 'fishing_rod') return 'Fish in rivers, lakes & sea';
  if (def.id === 'boat') return 'Sail water & cross oceans';
  if (def.category === 'relic') return def.description;
  const parts: string[] = [];
  if (def.damage > 0) parts.push(`${def.damage} DMG`);
  if (def.range > 0) parts.push(`${def.range}m`);
  return parts.join(' · ') || def.description;
}

export const InventoryModal: React.FC<InventoryModalProps> = ({
  initialCraftOpen = false,
  playerName,
  playerColor,
  inventory,
  hotbar,
  activeIndex,
  equippedShield,
  equippedArmor,
  onClose,
  onSelectSlot,
  onAssignSlot,
  onEquipGear,
  onEatFood,
  onUseMedkit,
  onCraftItem,
}) => {
  const [craftOpen, setCraftOpen] = useState(initialCraftOpen);
  const [craftTab, setCraftTab] = useState<'gear' | 'blueprints'>('gear');
  const [targetSlotIdx, setTargetSlotIdx] = useState<number>(activeIndex);

  const armorDef = equippedArmor ? ITEM_DEFINITIONS[equippedArmor] : null;
  const shieldDef = equippedShield ? ITEM_DEFINITIONS[equippedShield] : null;
  const armorPct = Math.round((armorDef?.defense ?? 0) * 100);
  const shieldPct = Math.round((shieldDef?.defense ?? 0) * 100);
  const armorPalette = equippedArmor ? ARMOR_COLORS[equippedArmor] : null;

  const activeEntry = hotbar[activeIndex] ?? { kind: 'item', id: 'hands' as ItemId };
  const heldItemId = activeEntry.kind === 'item' ? activeEntry.id : null;
  const heldColor =
    heldItemId === 'crystal_blade' || heldItemId === 'rifle'
      ? '#38bdf8'
      : heldItemId === 'battleaxe' || heldItemId === 'crossbow' || heldItemId === 'pickaxe'
        ? '#cbd5e1'
        : heldItemId === 'spear' || heldItemId === 'copper_pickaxe'
          ? '#ea7b3c'
          : heldItemId && heldItemId.startsWith('blueprint_')
            ? '#38bdf8'
            : '#b87a4b';

  const ownedItemIds = (Object.keys(inventory.items) as ItemId[]).filter(
    (id) => (inventory.items[id] ?? 0) > 0
  );

  const ownedArmors = ownedItemIds.filter((id) => ITEM_DEFINITIONS[id]?.category === 'armor');
  const ownedShields = ownedItemIds.filter((id) => ITEM_DEFINITIONS[id]?.category === 'shield');

  const canAfford = (cost: Partial<Record<ResourceType, number>>) => {
    for (const [res, amt] of Object.entries(cost) as Array<[ResourceType, number]>) {
      if ((inventory.resources[res] ?? 0) < amt) return false;
    }
    return true;
  };

  const pocketItems = POCKET_CRAFT_ORDER.filter((id) => {
    const def = ITEM_DEFINITIONS[id];
    return craftTab === 'blueprints' ? def.category === 'blueprint' : def.category !== 'blueprint';
  });

  const handleAssignItem = (itemId: ItemId) => {
    soundEngine.playUiClick();
    const slot = targetSlotIdx === 0 ? 1 : targetSlotIdx;
    onAssignSlot(slot, { kind: 'item', id: itemId });
    onSelectSlot(slot);
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-2.5 sm:p-4 bg-[rgba(6,9,13,0.76)]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl max-h-[88vh] flex flex-col bg-[#10151c] border border-white/12 rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Backpack className="w-4 h-4 text-amber-400" />
            <h2 className="font-display text-lg font-bold text-slate-100">
              {playerName}&apos;s Inventory
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                setCraftOpen((v) => !v);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                craftOpen
                  ? 'bg-amber-500 border-amber-400 text-slate-950'
                  : 'bg-[#18202c] hover:bg-[#222d3d] border-white/12 text-amber-300'
              }`}
            >
              <Hammer className="w-3.5 h-3.5" />
              Craft
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
              aria-label="Close inventory"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Resource Totals Strip */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 bg-[#0b0f14] border-b border-white/8 text-xs">
          {(Object.keys(RESOURCE_LABELS) as ResourceType[]).map((res) => {
            const qty = inventory.resources[res] ?? 0;
            return (
              <div key={res} className="flex items-center gap-1.5">
                <span className="text-slate-400 text-[11px]">{SHORT_RES[res]}</span>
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

        {/* Main Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left Column: Character Paperdoll & Gear Slots */}
          <div className="lg:col-span-4 flex flex-col gap-3">
            <div className="bg-[#0c1118] border border-white/10 rounded-xl p-3.5 flex flex-col items-center">
              <div className="w-full flex items-center justify-between text-[11px] text-slate-400 mb-1">
                <span>Equipped Loadout</span>
                <span className="font-mono-num text-sky-300">
                  DEF {armorPct}% · BLK {shieldPct}%
                </span>
              </div>

              {/* 2D SVG Survivor Preview */}
              <svg
                viewBox="0 0 180 210"
                className="w-40 h-44 my-1 drop-shadow-[0_10px_18px_rgba(0,0,0,0.6)]"
                aria-label="Character preview"
              >
                {/* Ground shadow */}
                <ellipse cx="90" cy="194" rx="44" ry="8" fill="rgba(0,0,0,0.45)" />

                {/* Legs */}
                <rect x="68" y="130" width="17" height="54" rx="6" fill="#273244" />
                <rect x="95" y="130" width="17" height="54" rx="6" fill="#273244" />
                <rect x="66" y="176" width="21" height="12" rx="4" fill="#1e242d" />
                <rect x="93" y="176" width="21" height="12" rx="4" fill="#1e242d" />

                {/* Torso / Shirt / Armor */}
                <rect
                  x="60"
                  y="72"
                  width="60"
                  height="64"
                  rx="10"
                  fill={armorPalette ? armorPalette.main : playerColor}
                />
                {armorPalette ? (
                  <>
                    <rect x="64" y="76" width="52" height="52" rx="7" fill={armorPalette.main} stroke={armorPalette.trim} strokeWidth="2.5" />
                    <path d="M64 102 H116" stroke={armorPalette.trim} strokeWidth="2" />
                    <rect x="46" y="72" width="18" height="16" rx="5" fill={armorPalette.trim} />
                    <rect x="116" y="72" width="18" height="16" rx="5" fill={armorPalette.trim} />
                  </>
                ) : (
                  <rect x="70" y="78" width="40" height="50" rx="6" fill="rgba(255,255,255,0.08)" />
                )}

                {/* Left Arm (Shield side) */}
                <rect x="40" y="76" width="16" height="52" rx="7" fill={armorPalette ? armorPalette.main : playerColor} />
                <circle cx="48" cy="130" r="7" fill="#e6b89c" />

                {/* Right Arm (Held item side) */}
                <rect x="124" y="76" width="16" height="52" rx="7" fill={armorPalette ? armorPalette.main : playerColor} />
                <circle cx="132" cy="130" r="7" fill="#e6b89c" />

                {/* Held Item Preview in Right Hand */}
                {heldItemId && heldItemId !== 'hands' && (
                  <g>
                    <rect x="130" y="78" width="6" height="58" rx="3" fill={heldColor} />
                    {heldItemId.startsWith('blueprint_') && (
                      <rect x="121" y="70" width="24" height="18" rx="3" fill="rgba(56,189,248,0.35)" stroke="#38bdf8" strokeWidth="1.5" />
                    )}
                  </g>
                )}

                {/* Shield Preview on Left Arm */}
                {equippedShield && (
                  <g>
                    <path
                      d="M26 86 H56 V118 C56 132 41 142 41 142 C41 142 26 132 26 118 Z"
                      fill={equippedShield === 'iron_shield' ? '#94a3b8' : '#7c4a24'}
                      stroke={equippedShield === 'iron_shield' ? '#e2e8f0' : '#b87a4b'}
                      strokeWidth="3"
                    />
                    <circle
                      cx="41"
                      cy="111"
                      r="5"
                      fill={equippedShield === 'iron_shield' ? '#f8fafc' : '#cbd5e1'}
                    />
                  </g>
                )}

                {/* Head & Hair / Helmet */}
                <circle cx="90" cy="46" r="22" fill="#e6b89c" />
                <circle cx="82" cy="46" r="2.3" fill="#1e293b" />
                <circle cx="98" cy="46" r="2.3" fill="#1e293b" />
                <path d="M84 55 Q90 59 96 55" stroke="#9f6c54" strokeWidth="2" fill="none" strokeLinecap="round" />
                {armorPalette ? (
                  <>
                    <path
                      d="M66 44 C66 24 114 24 114 44 L112 38 L68 38 Z"
                      fill={armorPalette.helm}
                      stroke={armorPalette.trim}
                      strokeWidth="2"
                    />
                    <rect x="87" y="25" width="6" height="14" rx="2" fill={armorPalette.trim} />
                  </>
                ) : (
                  <path d="M68 42 C68 23 112 23 112 42 Q90 32 68 42 Z" fill="#292524" />
                )}
              </svg>

              {/* Armor & Shield Quick Slots */}
              <div className="w-full grid grid-cols-2 gap-2 mt-2">
                <div className="bg-[#151b23] border border-white/10 rounded-lg p-2">
                  <div className="flex items-center gap-1 text-[10px] text-slate-400 mb-0.5">
                    <ShieldCheck className="w-3 h-3 text-sky-400" />
                    Armor
                  </div>
                  <div className="text-xs font-semibold text-slate-100 truncate">
                    {armorDef ? armorDef.name : 'None'}
                  </div>
                </div>
                <div className="bg-[#151b23] border border-white/10 rounded-lg p-2">
                  <div className="flex items-center gap-1 text-[10px] text-slate-400 mb-0.5">
                    <Shield className="w-3 h-3 text-amber-400" />
                    Shield
                  </div>
                  <div className="text-xs font-semibold text-slate-100 truncate">
                    {shieldDef ? shieldDef.name : 'None'}
                  </div>
                </div>
              </div>

              {(ownedArmors.length > 0 || ownedShields.length > 0) && (
                <div className="w-full mt-2.5 pt-2.5 border-t border-white/8 space-y-1.5">
                  <div className="text-[10px] text-slate-400">Owned Armor &amp; Shields</div>
                  <div className="flex flex-wrap gap-1.5">
                    {[...ownedArmors, ...ownedShields].map((gearId) => {
                      const isEq = equippedArmor === gearId || equippedShield === gearId;
                      return (
                        <button
                          key={gearId}
                          type="button"
                          onClick={() => {
                            soundEngine.playUiClick();
                            onEquipGear(gearId);
                          }}
                          className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                            isEq
                              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                              : 'bg-[#18202c] hover:bg-[#212c3c] border-white/10 text-slate-200'
                          }`}
                        >
                          {ITEM_DEFINITIONS[gearId].name} {isEq ? '✓' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Hotbar Target Slot Selector */}
            <div className="bg-[#0c1118] border border-white/10 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-300 font-medium">Hotbar Slots (click to target)</span>
                <span className="text-amber-300 font-mono-num">Slot {targetSlotIdx + 1}</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {hotbar.map((entry, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setTargetSlotIdx(idx);
                      onSelectSlot(idx);
                    }}
                    className={`px-2 py-1.5 rounded-lg border text-left transition-colors ${
                      targetSlotIdx === idx
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-[#151b23] border-white/8 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <div className="text-[9px] font-mono-num text-slate-400">#{idx + 1}</div>
                    <div className="text-[11px] font-medium truncate">
                      {getHotbarDisplayName(entry)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Pocket Crafting Drawer OR Owned Items Pack */}
          <div className="lg:col-span-8 flex flex-col gap-3">
            {craftOpen ? (
              <div className="flex flex-col gap-3 bg-[#0c1118] border border-amber-400/25 rounded-xl p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Pocket Woodcraft &amp; Blueprints
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Basic wooden gear and structure holograms. Place blueprints and fill them on site.
                    </p>
                  </div>
                  <div className="flex items-center gap-1 p-0.5 bg-[#151b23] rounded-lg border border-white/8">
                    <button
                      type="button"
                      onClick={() => setCraftTab('gear')}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                        craftTab === 'gear'
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      Wooden Gear
                    </button>
                    <button
                      type="button"
                      onClick={() => setCraftTab('blueprints')}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                        craftTab === 'blueprints'
                          ? 'bg-sky-500 text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      Blueprints
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {pocketItems.map((id) => {
                    const def = ITEM_DEFINITIONS[id];
                    const affordable = canAfford(def.cost);
                    const owned = inventory.items[id] ?? 0;

                    return (
                      <div
                        key={id}
                        className="flex flex-col justify-between gap-2 p-3 rounded-lg bg-[#151b23] border border-white/8"
                      >
                        <div className="space-y-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-sm font-semibold text-slate-100 truncate">
                              {def.name}
                            </span>
                            {owned > 0 && (
                              <span className="font-mono-num text-[11px] text-emerald-400 font-medium shrink-0">
                                ×{owned}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400">{getItemSummary(def)}</div>
                          <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 pt-0.5 text-[11px] font-mono-num">
                            {(Object.entries(def.cost) as Array<[ResourceType, number]>).map(
                              ([res, amt]) => {
                                const have = inventory.resources[res] ?? 0;
                                const ok = have >= amt;
                                return (
                                  <span
                                    key={res}
                                    className={ok ? 'text-slate-300' : 'text-rose-400'}
                                  >
                                    {SHORT_RES[res]} {ok ? amt : `${have}/${amt}`}
                                  </span>
                                );
                              }
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-1.5 pt-1.5 border-t border-white/6">
                          {owned > 0 && def.category !== 'shield' && (
                            <button
                              type="button"
                              onClick={() => handleAssignItem(id)}
                              className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-white/10 text-slate-200 text-xs font-medium"
                            >
                              Equip
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={!affordable}
                            onClick={() => {
                              soundEngine.playCraft();
                              onCraftItem(id);
                            }}
                            className="px-3 py-1 rounded-md bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs transition-colors"
                          >
                            Craft
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-100">Pack Items</h3>
                  <span className="text-[11px] text-slate-400">
                    Need advanced tools or armor? Craft a Forge Workbench blueprint!
                  </span>
                </div>

                {ownedItemIds.length === 0 ? (
                  <div className="p-6 rounded-xl bg-[#0c1118] border border-white/8 text-center text-xs text-slate-400">
                    Your pack is empty. Gather Timber and Fiber, then press <span className="text-amber-300 font-semibold">Craft</span> above to make wooden tools or blueprints.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {ownedItemIds.map((id) => {
                      const def = ITEM_DEFINITIONS[id];
                      const count = inventory.items[id] ?? 0;
                      const isGear = def.category === 'armor' || def.category === 'shield';
                      const isEquipped = equippedArmor === id || equippedShield === id;
                      const isFood = def.category === 'food';
                      const isMed = id === 'medkit';
                      const isRelicOrAmmo = def.category === 'relic' || def.category === 'ammo';

                      return (
                        <div
                          key={id}
                          className={`flex flex-col justify-between gap-2 p-3 rounded-lg border ${
                            isEquipped
                              ? 'bg-[#121e1a] border-emerald-400/35'
                              : 'bg-[#151b23] border-white/8'
                          }`}
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-sm font-semibold text-slate-100 truncate">
                                {def.name}
                              </span>
                              <span className="font-mono-num text-xs text-emerald-400 font-semibold shrink-0">
                                ×{count}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400">{getItemSummary(def)}</div>
                          </div>

                          <div className="flex items-center justify-end gap-1.5 pt-1.5 border-t border-white/6">
                            {isFood && (
                              <button
                                type="button"
                                onClick={() => {
                                  soundEngine.playEat();
                                  onEatFood(id);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/35 text-emerald-200 text-xs font-medium"
                              >
                                <Utensils className="w-3 h-3" />
                                Eat
                              </button>
                            )}
                            {isMed && (
                              <button
                                type="button"
                                onClick={() => {
                                  soundEngine.playEat();
                                  onUseMedkit();
                                }}
                                className="px-2.5 py-1 rounded-md bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/35 text-emerald-200 text-xs font-medium"
                              >
                                Use
                              </button>
                            )}
                            {isGear && (
                              <button
                                type="button"
                                disabled={isEquipped}
                                onClick={() => {
                                  soundEngine.playUiClick();
                                  onEquipGear(id);
                                }}
                                className={`px-2.5 py-1 rounded-md border text-xs font-medium ${
                                  isEquipped
                                    ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                                    : 'bg-sky-500 hover:bg-sky-400 border-sky-400 text-slate-950 font-semibold'
                                }`}
                              >
                                {isEquipped ? 'Equipped' : 'Equip'}
                              </button>
                            )}
                            {!isGear && !isRelicOrAmmo && (
                              <button
                                type="button"
                                onClick={() => handleAssignItem(id)}
                                className="px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/35 text-amber-200 text-xs font-medium"
                              >
                                Hotbar #{targetSlotIdx === 0 ? 2 : targetSlotIdx + 1}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
