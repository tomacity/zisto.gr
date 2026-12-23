import HotelOrders from "./HotelOrders";
import MenuManagement from "./MenuManagement";
import { Pencil as TablePencil, Copy as TableCopy, Check as TableCheck, Eye as TableEye, EyeOff as TableEyeOff, Trash2 as TableTrash, X as TableClose, QrCode as TableQr } from "lucide-react";
import { GlobalLoader } from "../ui/GlobalLoader";
import { CountUp, MetricValue } from "../ui/CountUp";
import { startLiveRefresh } from "../../lib/live-refresh.js";
import { DayPicker } from "react-day-picker";
import "react-day-picker/style.css";

import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
  type FormEvent,
} from "react";

import {
  DndContext,
  closestCenter,
} from "@dnd-kit/core";

import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";

import { CSS } from "@dnd-kit/utilities";

import { createPortal } from "react-dom";
import { supabase } from "../../lib/supabase";
import { AdminPage } from "../../pages/AdminPage";
import { ZistoConfiguratorSection } from "./ZistoConfiguratorSection";
import { ConfettiBurst } from "./ConfettiBurst";
import { AppointmentsTab } from "./AppointmentsTab";
import { RestaurantReservationsTab } from "./RestaurantReservationsTab";

const WORDMARK = "/images/zisto-wordmark.png";
const WORDMARKWHITE = "/images/zisto-wordmark-white.png";
const MONOGRAM = "/images/zisto-monogram.png";

const RED = "#DC2727";
const INK = "#222222";

const GREEK_REGIONS = [
  "Ανατολική Μακεδονία και Θράκη",
  "Αττική",
  "Βόρειο Αιγαίο",
  "Δυτική Ελλάδα",
  "Δυτική Μακεδονία",
  "Ήπειρος",
  "Θεσσαλία",
  "Ιόνια Νησιά",
  "Κεντρική Μακεδονία",
  "Κρήτη",
  "Νότιο Αιγαίο",
  "Πελοπόννησος",
  "Στερεά Ελλάδα",
].sort((a, b) =>
  a.localeCompare(b, "el-GR"),
);

const ELSTAT_SETTLEMENTS_URL =
  "https://sdigmap.tee.gov.gr/mapping/rest/services/UDM/UDM_SERVICE_ELSTAT/MapServer/18/query";

const ELSTAT_REGIONAL_UNITS_URL =
  "https://sdigmap.tee.gov.gr/mapping/rest/services/UDM/UDM_SERVICE_ELSTAT/MapServer/3/query";

let greekSettlementsCache:
  | string[]
  | null = null;

let greekSettlementsPromise:
  | Promise<string[]>
  | null = null;

function normalizeGreekSearch(
  value: string,
) {
  return value
    .normalize("NFD")
    .replace(
      /[\u0300-\u036f]/g,
      "",
    )
    .toLocaleLowerCase(
      "el-GR",
    )
    .trim();
}

function cleanSettlementName(
  value: string,
) {
  return value
    .trim()
    .replace(
      /,\s*(ο|η|το|οι|τα)\s*$/iu,
      "",
    )
    .trim();
}

function pointInRing(
  point: [number, number],
  ring: number[][],
) {
  const [x, y] = point;
  let inside = false;

  for (
    let i = 0,
      j = ring.length - 1;
    i < ring.length;
    j = i++
  ) {
    const xi = ring[i]?.[0];
    const yi = ring[i]?.[1];
    const xj = ring[j]?.[0];
    const yj = ring[j]?.[1];

    if (
      typeof xi !== "number" ||
      typeof yi !== "number" ||
      typeof xj !== "number" ||
      typeof yj !== "number"
    ) {
      continue;
    }

    const intersects =
      yi > y !== yj > y &&
      x <
        ((xj - xi) *
          (y - yi)) /
          (yj - yi || 1e-12) +
          xi;

    if (intersects) {
      inside = !inside;
    }
  }

  return inside;
}

function pointInPolygon(
  point: [number, number],
  rings: number[][][],
) {
  let inside = false;

  for (const ring of rings) {
    if (
      ring.length >= 3 &&
      pointInRing(
        point,
        ring,
      )
    ) {
      inside = !inside;
    }
  }

  return inside;
}

function formatRegionalUnitName(
  value: string,
) {
  const cleaned = value
    .trim()
    .replace(
      /^ΠΕΡΙΦΕΡΕΙΑΚΗ\s+ΕΝΟΤΗΤΑ\s+/iu,
      "",
    )
    .replace(
      /^Π\.\s*Ε\.\s*/iu,
      "",
    )
    .toLocaleLowerCase(
      "el-GR",
    );

  return cleaned.replace(
    /(^|[\s-])([\p{L}])/gu,
    (
      match,
      prefix: string,
      letter: string,
    ) =>
      `${prefix}${letter.toLocaleUpperCase(
        "el-GR",
      )}`,
  );
}

async function loadRegionalUnits() {
  const params =
    new URLSearchParams({
      where: "1=1",
      outFields: "NAME_GR",
      returnGeometry: "true",
      outSR: "2100",
      f: "json",
    });

  const response =
    await fetch(
      `${ELSTAT_REGIONAL_UNITS_URL}?${params.toString()}`,
    );

  if (!response.ok) {
    throw new Error(
      "Δεν ήταν δυνατή η φόρτωση των Περιφερειακών Ενοτήτων.",
    );
  }

  const result =
    await response.json();

  return Array.isArray(
    result.features,
  )
    ? result.features
        .map(
          (
            feature: any,
          ) => ({
            name:
              typeof feature
                ?.attributes
                ?.NAME_GR ===
              "string"
                ? formatRegionalUnitName(
                    feature.attributes.NAME_GR,
                  )
                : "",
            rings:
              Array.isArray(
                feature
                  ?.geometry
                  ?.rings,
              )
                ? feature.geometry.rings
                : [],
          }),
        )
        .filter(
          (
            unit: {
              name: string;
              rings: number[][][];
            },
          ) =>
            unit.name.length >
              0 &&
            unit.rings.length >
              0,
        )
    : [];
}

async function loadGreekSettlements() {
  if (greekSettlementsCache) {
    return greekSettlementsCache;
  }

  if (greekSettlementsPromise) {
    return greekSettlementsPromise;
  }

  greekSettlementsPromise =
    (async () => {
      const regionalUnits =
        await loadRegionalUnits();

      const collected:
        string[] = [];

      const pageSize = 2000;

      for (
        let offset = 0;
        offset < 30000;
        offset += pageSize
      ) {
        const params =
          new URLSearchParams({
            where:
              "OIKISMOS IS NOT NULL",
            outFields:
              "OIKISMOS",
            returnGeometry:
              "true",
            outSR: "2100",
            orderByFields:
              "OIKISMOS",
            resultOffset:
              String(offset),
            resultRecordCount:
              String(pageSize),
            f: "json",
          });

        const response =
          await fetch(
            `${ELSTAT_SETTLEMENTS_URL}?${params.toString()}`,
          );

        if (!response.ok) {
          throw new Error(
            "Δεν ήταν δυνατή η φόρτωση των πόλεων.",
          );
        }

        const result =
          await response.json();

        const features =
          Array.isArray(
            result.features,
          )
            ? result.features
            : [];

        for (
          const feature of features
        ) {
          const rawName =
            feature
              ?.attributes
              ?.OIKISMOS;

          const x =
            feature
              ?.geometry
              ?.x;

          const y =
            feature
              ?.geometry
              ?.y;

          if (
            typeof rawName !==
              "string" ||
            typeof x !==
              "number" ||
            typeof y !==
              "number"
          ) {
            continue;
          }

          const settlementName =
            cleanSettlementName(
              rawName,
            );

          const regionalUnit =
            regionalUnits.find(
              (unit) =>
                pointInPolygon(
                  [x, y],
                  unit.rings,
                ),
            );

          collected.push(
            regionalUnit
              ? `${settlementName}, ${regionalUnit.name}`
              : settlementName,
          );
        }

        if (
          features.length <
            pageSize &&
          !result.exceededTransferLimit
        ) {
          break;
        }
      }

      greekSettlementsCache =
        Array.from(
          new Set(
            collected,
          ),
        ).sort((a, b) =>
          a.localeCompare(
            b,
            "el-GR",
          ),
        );

      return greekSettlementsCache;
    })().catch((error) => {
      greekSettlementsPromise =
        null;
      throw error;
    });

  return greekSettlementsPromise;
}

function SearchableSelect({
  value,
  onChange,
  options,
  loadOptions,
  placeholder,
  emptyMessage =
    "Δεν βρέθηκε επιλογή.",
}: {
  value: string;
  onChange: (
    value: string,
  ) => void;
  options?: string[];
  loadOptions?: () =>
    Promise<string[]>;
  placeholder: string;
  emptyMessage?: string;
}) {
  const rootRef =
    useRef<HTMLDivElement | null>(
      null,
    );
  const [
    availableOptions,
    setAvailableOptions,
  ] = useState<string[]>(
    options ?? [],
  );
  const [open, setOpen] =
    useState(false);
  const [loading, setLoading] =
    useState(false);
  const [loadError, setLoadError] =
    useState("");

  useEffect(() => {
    if (options) {
      setAvailableOptions(
        options,
      );
    }
  }, [options]);

  useEffect(() => {
    function handlePointerDown(
      event: MouseEvent,
    ) {
      if (
        rootRef.current &&
        !rootRef.current.contains(
          event.target as Node,
        )
      ) {
        setOpen(false);
      }
    }

    document.addEventListener(
      "mousedown",
      handlePointerDown,
    );

    return () => {
      document.removeEventListener(
        "mousedown",
        handlePointerDown,
      );
    };
  }, []);

  async function ensureOptions() {
    if (
      !loadOptions ||
      availableOptions.length >
        0 ||
      loading
    ) {
      return;
    }

    try {
      setLoading(true);
      setLoadError("");

      const loaded =
        await loadOptions();

      setAvailableOptions(
        loaded,
      );
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : "Δεν ήταν δυνατή η φόρτωση.",
      );
    } finally {
      setLoading(false);
    }
  }

  const normalizedQuery =
    normalizeGreekSearch(value);

  const filteredOptions =
    availableOptions
      .filter((option) => {
        if (!normalizedQuery) {
          return true;
        }

        return normalizeGreekSearch(
          option,
        ).includes(
          normalizedQuery,
        );
      })
      .slice(0, 250);

  return (
    <div
      ref={rootRef}
      className="relative"
    >
      <div className="relative">
        <input
          value={value}
          onChange={(event) => {
            onChange(
              event.target.value,
            );
            setOpen(true);
            void ensureOptions();
          }}
          onFocus={() => {
            setOpen(true);
            void ensureOptions();
          }}
          placeholder={
            placeholder
          }
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-4 pr-11 text-[13px] font-semibold outline-none focus:border-[#222]"
        />

        <button
          type="button"
          onClick={() => {
            setOpen(
              (current) =>
                !current,
            );
            void ensureOptions();
          }}
          className="absolute inset-y-0 right-0 grid w-11 place-items-center text-[#222]/40 transition hover:text-[#222]"
          aria-label="Άνοιγμα επιλογών"
        >
          <svg
            viewBox="0 0 16 16"
            className={`h-4 w-4 transition-transform ${
              open
                ? "rotate-180"
                : ""
            }`}
            fill="none"
            aria-hidden="true"
          >
            <path
              d="m4 6 4 4 4-4"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>

      {open && (
        <div className="absolute z-[80] mt-2 max-h-72 w-full overflow-y-auto rounded-[14px] border border-black/10 bg-white p-1.5 shadow-[0_18px_45px_-20px_rgba(0,0,0,0.28)]">
          {loading ? (
            <p className="px-3 py-4 text-[11px] font-semibold text-[#222]/40">
              Φόρτωση επιλογών...
            </p>
          ) : loadError ? (
            <button
              type="button"
              onClick={() => {
                setAvailableOptions(
                  [],
                );
                void ensureOptions();
              }}
              className="w-full rounded-[10px] px-3 py-4 text-left text-[11px] font-semibold text-red-600 hover:bg-red-50"
            >
              {loadError} Πάτησε για
              νέα προσπάθεια.
            </button>
          ) : filteredOptions.length >
            0 ? (
            filteredOptions.map(
              (option) => (
                <button
                  key={option}
                  type="button"
                  onMouseDown={(
                    event,
                  ) =>
                    event.preventDefault()
                  }
                  onClick={() => {
                    onChange(
                      option,
                    );
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-[10px] px-3 py-2.5 text-left text-[12px] font-semibold transition hover:bg-[#F6F6F4] ${
                    option === value
                      ? "bg-[#222] text-white hover:bg-[#222]"
                      : "text-[#222]"
                  }`}
                >
                  <span>
                    {option}
                  </span>

                  {option ===
                    value && (
                    <span className="text-[10px]">
                      ✓
                    </span>
                  )}
                </button>
              ),
            )
          ) : (
            <p className="px-3 py-4 text-[11px] font-semibold text-[#222]/40">
              {emptyMessage}
            </p>
          )}

          {!loading &&
            !loadError &&
            availableOptions.length >
              250 &&
            filteredOptions.length ===
              250 && (
              <p className="border-t border-black/5 px-3 py-3 text-[10px] text-[#222]/35">
                Γράψε περισσότερα
                γράμματα για να
                περιορίσεις τα
                αποτελέσματα.
              </p>
            )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Shared: reveal on scroll                                          */
/* ------------------------------------------------------------------ */
function useReveal<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            setOn(true);
            io.disconnect();
          }
        });
      },
      { threshold: 0.15 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return { ref, on };
}

function Reveal({
  children,
  delay = 0,
  className = "",
  as: Tag = "div",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  as?: any;
}) {
  const { ref, on } = useReveal<HTMLDivElement>();
  return (
    <Tag
      ref={ref}
      className={className}
      style={{
        opacity: on ? 1 : 0,
        transform: on ? "translateY(0)" : "translateY(28px)",
        filter: on ? "blur(0)" : "blur(6px)",
        transition: `opacity 900ms cubic-bezier(0.22,1,0.36,1) ${delay}ms, transform 900ms cubic-bezier(0.22,1,0.36,1) ${delay}ms, filter 700ms ease-out ${delay}ms`,
        willChange: "opacity, transform",
      }}
    >
      {children}
    </Tag>
  );
}

/* ------------------------------------------------------------------ */
/*  Magnetic wrapper                                                  */
/* ------------------------------------------------------------------ */
function Magnetic({ children, strength = 0.3 }: { children: ReactNode; strength?: number }) {
  const [t, setT] = useState({ x: 0, y: 0 });
  return (
    <div
      onMouseMove={(e) => {
        const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
        const x = e.clientX - (r.left + r.width / 2);
        const y = e.clientY - (r.top + r.height / 2);
        setT({ x: x * strength, y: y * strength });
      }}
      onMouseLeave={() => setT({ x: 0, y: 0 })}
      style={{
        transform: `translate3d(${t.x}px, ${t.y}px, 0)`,
        transition: "transform 400ms cubic-bezier(0.22,1,0.36,1)",
      }}
      className="inline-block will-change-transform"
    >
      {children}
    </div>
  );
}

function DashboardAppear({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(false);

    let secondFrame = 0;

    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        setVisible(true);
      });
    });

    return () => {
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
    };
  }, []);

  return (
    <div
      className={className}
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? "translateY(0)" : "translateY(28px)",
        filter: visible ? "blur(0)" : "blur(6px)",
        transition: `opacity 900ms cubic-bezier(0.22,1,0.36,1) ${delay}ms, transform 900ms cubic-bezier(0.22,1,0.36,1) ${delay}ms, filter 700ms ease-out ${delay}ms`,
        willChange: "opacity, transform, filter",
      }}
    >
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Steam SVG (brand motif) — 3 curls, middle is red                  */
/* ------------------------------------------------------------------ */
function Steam({
  className = "",
  stroke = INK,
  redStroke = RED,
  strokeWidth = 6,
  animate = false,
}: {
  className?: string;
  stroke?: string;
  redStroke?: string;
  strokeWidth?: number;
  animate?: boolean;
}) {
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      <g
        fill="none"
        strokeLinecap="round"
        strokeWidth={strokeWidth}
        style={
          animate
            ? { transformOrigin: "50% 100%", animation: "zisto-steam 4.2s ease-in-out infinite" }
            : undefined
        }
      >
        <path d="M22 88 C28 66 16 56 26 36 C34 48 22 24 34 8" stroke={stroke} opacity={0.85} />
        <path d="M50 92 C58 66 42 52 56 30 C66 46 50 18 66 4" stroke={redStroke} />
        <path d="M78 88 C84 66 72 56 82 36 C90 48 78 24 90 8" stroke={stroke} opacity={0.85} />
      </g>
    </svg>
  );
}

/* ================================================================== */
/*  NAV                                                               */
/* ================================================================== */
const NAV_LINKS = [
  {
    label: "Υπηρεσίες",
    href: "#services",
    description: "Τι προσφέρει το Zisto",
  },
  {
    label: "Πώς δουλεύει",
    href: "#how",
    description: "Η εμπειρία βήμα-βήμα",
  },
  {
    label: "Φτιάξε το Zisto σου",
    href: "#configure",
    description: "Βρες τη σωστή λύση για την επιχείρησή σου",
  },
];

function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <>
      <header
        className={`fixed inset-x-0 top-0 z-50 transition-all duration-500 ${
          scrolled
            ? "border-b border-black/5 bg-white/80 backdrop-blur-xl"
            : "border-b border-transparent bg-transparent"
        }`}
      >
        <div className="mx-auto grid h-16 w-full max-w-[1400px] grid-cols-[1fr_auto] items-center gap-4 px-5 md:h-20 md:grid-cols-[auto_1fr_auto] md:px-10">
         <a
            href="#top"
            className="flex h-14 w-14 items-center justify-center md:h-auto md:w-auto"
            aria-label="Zisto — αρχική"
          >
            {/* Desktop logo */}
            <img
              src={WORDMARK}
              alt="Zisto"
              className="hidden h-6 w-auto md:block"
              draggable={false}
            />
          
            {/* Mobile monogram */}
            <img
              src={MONOGRAM}
              alt=""
              className={`h-12 w-12 scale-[1.55] object-contain transition duration-300 md:hidden ${
                open ? "brightness-0 invert" : ""
              }`}
              draggable={false}
            />
          </a>

          <nav className="hidden justify-center md:flex">
            <div className="flex items-center gap-9">
              {NAV_LINKS.map((l) => (
                <a
                  key={l.label}
                  href={l.href}
                  className="group relative text-[11.5px] font-semibold uppercase tracking-[0.18em] text-[#222]/70 transition-colors hover:text-[#222]"
                >
                  {l.label}
                  <span className="absolute -bottom-1 left-0 h-[2px] w-full origin-right scale-x-0 bg-[#DC2727] transition-transform duration-500 group-hover:origin-left group-hover:scale-x-100" />
                </a>
              ))}
            </div>
          </nav>

          <div className="hidden items-center justify-end gap-3 md:flex">
            <a
              href="/#/login"
              className="group relative px-3 py-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#222]/65 transition-colors hover:text-[#222]"
            >
              Σύνδεση
              <span className="absolute inset-x-3 bottom-0 h-[2px] origin-right scale-x-0 bg-[#DC2727] transition-transform duration-500 group-hover:origin-left group-hover:scale-x-100" />
            </a>
          
            <Magnetic strength={0.25}>
              <a
                href="#contact"
                className="group inline-flex items-center gap-2 rounded-full bg-[#222] px-5 py-2.5 text-[12px] font-bold uppercase tracking-[0.16em] text-white transition-colors hover:bg-[#DC2727]"
              >
                Ξεκίνα
                <span className="transition-transform duration-300 group-hover:translate-x-1">
                  →
                </span>
              </a>
            </Magnetic>
          </div>

          <button
            onClick={() => setOpen((v) => !v)}
            aria-label={open ? "Κλείσιμο μενού" : "Άνοιγμα μενού"}
            aria-expanded={open}
            className="justify-self-end grid h-11 w-11 place-items-center rounded-full border border-black/10 bg-white/80 backdrop-blur md:hidden"
          >
            <span className="relative block h-3 w-5">
              <span
                className={`absolute left-0 top-0 h-[2px] w-full bg-[#222] transition-transform duration-300 ${
                  open ? "translate-y-[5px] rotate-45" : ""
                }`}
              />
              <span
                className={`absolute left-0 top-[10px] h-[2px] w-full bg-[#222] transition-transform duration-300 ${
                  open ? "-translate-y-[5px] -rotate-45" : ""
                }`}
              />
            </span>
          </button>
        </div>
      </header>

      {/* Mobile fullscreen overlay */}
      <div
        className={`fixed inset-0 z-40 flex flex-col bg-[#222] text-white transition-all duration-500 md:hidden ${
          open ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
        }`}
        style={{ transform: open ? "translateY(0)" : "translateY(-2%)" }}
      >
        <div className="flex-1 overflow-y-auto px-6 pb-10 pt-24">
          <p className="mb-4 font-mono text-[9px] font-bold uppercase tracking-[0.28em] text-white/35">
            Πλοήγηση
          </p>
          
          <ul className="flex flex-col border-y border-white/10 divide-y divide-white/10">
            {NAV_LINKS.map((l, i) => (
              <li
                key={l.label}
                style={{
                  transitionDelay: `${open ? 120 + i * 70 : 0}ms`,
                  opacity: open ? 1 : 0,
                  transform: open
                    ? "translateY(0)"
                    : "translateY(20px)",
                  transition:
                    "opacity 500ms ease, transform 600ms cubic-bezier(0.22,1,0.36,1)",
                }}
              >
                <a
                  href={l.href}
                  onClick={() => setOpen(false)}
                  className="flex w-full items-center gap-4 py-5"
                >
                  <span className="w-7 flex-shrink-0 font-mono text-[10px] font-bold text-[#DC2727]">
                    0{i + 1}
                  </span>
          
                  <div className="min-w-0 flex-1">
                    <span className="block text-[8vw] font-black leading-[0.95] tracking-[-0.03em] text-white">
                      {l.label}
                    </span>
          
                    <span className="mt-2 block text-[10px] font-semibold uppercase tracking-[0.16em] text-white/40">
                      {l.description}
                    </span>
                  </div>
          
                  <span className="text-[20px] font-light text-white/35">
                    →
                  </span>
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-14 flex flex-wrap gap-3">
            <a
              href="/#/login"
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-3 rounded-full border border-white/20 px-6 py-4 text-sm font-bold uppercase tracking-[0.18em] text-white"
            >
              Σύνδεση
            </a>
          
            <a
              href="#contact"
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-3 rounded-full bg-[#DC2727] px-6 py-4 text-sm font-bold uppercase tracking-[0.18em] text-white"
            >
              Ξεκίνα <span>→</span>
            </a>
          </div>
        </div>
        <div className="border-t border-white/10 px-6 py-5 text-[10px] uppercase tracking-[0.24em] text-white/50">
          hello@zisto.gr
        </div>
      </div>
    </>
  );
}
/* ================================================================== */
/*  RATING SYSTEM                                                              */
/* ================================================================== */
function StarRating() {
  const [hoveredStar, setHoveredStar] = useState(0);
  const [selectedStar, setSelectedStar] = useState(0);
  const [showConfetti, setShowConfetti] = useState(false);

  const handleStarClick = (star: number) => {
    setSelectedStar(star);

    if (star >= 4) {
      setShowConfetti(false);

      window.setTimeout(() => {
        setShowConfetti(true);
      }, 10);

      window.setTimeout(() => {
        setShowConfetti(false);
      }, 1800);
    }
  };

  const activeStars = hoveredStar || selectedStar;

  return (
    <>
      <div
        className="relative z-[100] mt-5 flex items-center justify-center gap-2 pointer-events-auto"
        onMouseLeave={() => setHoveredStar(0)}
        aria-label="Αξιολόγηση με αστέρια"
      >
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            onMouseEnter={() => setHoveredStar(star)}
            onFocus={() => setHoveredStar(star)}
            onMouseLeave={() => setHoveredStar(0)}
            onBlur={() => setHoveredStar(0)}
            onClick={() => handleStarClick(star)}
            className="relative z-[101] cursor-pointer border-0 bg-transparent p-1 pointer-events-auto"
            aria-label={`${star} αστέρια`}
            aria-pressed={selectedStar === star}
          >
            <svg
              viewBox="0 0 24 24"
              className={`h-8 w-8 transition-all duration-200 ${
                star <= activeStars
                  ? "scale-110 fill-[#DC2727] stroke-[#DC2727]"
                  : "fill-transparent stroke-[#222222]"
              }`}
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 2.75l2.85 5.78 6.38.93-4.62 4.5 1.09 6.35L12 17.32l-5.7 2.99 1.09-6.35-4.62-4.5 6.38-.93L12 2.75z" />
            </svg>
          </button>
        ))}
      </div>

      {showConfetti && <ConfettiBurst />}
    </>
  );
}

/* ================================================================== */
/*  HERO                                                              */
/* ================================================================== */
function Hero() {
  const [scrollY, setScrollY] = useState(0);
  const [mouse, setMouse] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const onScroll = () => setScrollY(window.scrollY);
    const onMove = (e: MouseEvent) => {
      setMouse({
        x: (e.clientX / window.innerWidth - 0.5) * 2,
        y: (e.clientY / window.innerHeight - 0.5) * 2,
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("mousemove", onMove);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("mousemove", onMove);
    };
  }, []);

  return (
    <section
      id="top"
      className="relative flex min-h-screen w-full items-center overflow-hidden bg-white pt-28 md:pt-32"
    >
      {/* Background layers */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(1200px 700px at 88% 8%, rgba(220,39,39,0.10), transparent 60%), radial-gradient(900px 700px at -10% 90%, rgba(34,34,34,0.05), transparent 60%)",
          }}
        />
        {/* Grid */}
        <div
          className="absolute inset-0 opacity-[0.035]"
          style={{
            backgroundImage:
              "linear-gradient(to right, #222 1px, transparent 1px), linear-gradient(to bottom, #222 1px, transparent 1px)",
            backgroundSize: "72px 72px",
            maskImage: "radial-gradient(ellipse at center, black 40%, transparent 78%)",
          }}
        />
        {/* Giant background wordmark */}
        <div
          className="absolute inset-x-0 bottom-[-4vw] flex justify-center"
          style={{ transform: `translateY(${scrollY * 0.12}px)` }}
        >
          <span
            className="select-none text-[36vw] font-black leading-none tracking-[-0.06em] text-[#222]"
            style={{ opacity: 0.035 }}
          >
            ZISTO
          </span>
        </div>
      </div>

      <div className="mx-auto grid w-full max-w-[1400px] grid-cols-1 items-center gap-12 px-5 pb-24 md:px-10 md:pb-32 lg:grid-cols-12 lg:gap-8">
        {/* Left: headline */}
        <div className="lg:col-span-8">

          <h1 className="mt-7 font-black leading-[0.98] tracking-[-0.045em] text-[#222] sm:leading-[0.92] lg:leading-[0.86]">
            <Reveal delay={180} as="span" className="block text-[16vw] sm:text-[13vw] lg:text-[10.5vw] xl:text-[11.5rem]">
              Ένα άγγιγμα.
            </Reveal>
            <Reveal delay={340} as="span" className="block text-[16vw] sm:text-[13vw] lg:text-[10.5vw] xl:text-[11.5rem]">
              <span className="text-[#DC2727]">Όλη</span> η
            </Reveal>
            <Reveal delay={480} as="span" className="block text-[16vw] sm:text-[13vw] lg:text-[10.5vw] xl:text-[11.5rem]">
              εικόνα σου.
            </Reveal>
          </h1>

          <div className="mt-10 grid max-w-2xl grid-cols-1 gap-8 md:grid-cols-[1fr_auto] md:items-end">
            <Reveal delay={640}>
              <p className="text-[15px] leading-relaxed text-[#222]/70 md:text-[17px]">
                Φτιάχνουμε το φυσικό &amp; ψηφιακό kit που μετατρέπει κάθε
                ικανοποιημένο πελάτη της επιχείρησής σου σε 5άστερο review — χωρίς
                να σηκωθεί από το τραπέζι.
              </p>
            </Reveal>
          </div>

          <Reveal delay={780}>
            <div className="mt-10 flex flex-wrap items-center gap-4">
              <Magnetic>
                <a
                  href="#configure"
                  className="group inline-flex items-center gap-3 rounded-full bg-[#222] px-7 py-4 text-[13px] font-bold uppercase tracking-[0.16em] text-white shadow-[0_20px_40px_-15px_rgba(34,34,34,0.55)] transition-all duration-300 hover:bg-[#DC2727] hover:shadow-[0_30px_60px_-15px_rgba(220,39,39,0.55)]"
                >
                  Ξεκίνα το δικό σου kit
                  <span className="transition-transform duration-300 group-hover:translate-x-1">→</span>
                </a>
              </Magnetic>
              <Magnetic>
                <a
                  href="#how"
                  className="group inline-flex items-center gap-3 rounded-full border border-black/15 bg-white/60 px-7 py-4 text-[13px] font-bold uppercase tracking-[0.16em] text-[#222] backdrop-blur transition-all duration-300 hover:border-[#222] hover:bg-white"
                >
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-[#222] text-[9px] text-white">
                    ▶
                  </span>
                  Δες πώς δουλεύει
                </a>
              </Magnetic>
            </div>
          </Reveal>
        </div>

        {/* Right: steam mark */}
        <div className="relative lg:col-span-4">
          <div
            className="relative mx-auto aspect-square w-full max-w-[380px]"
            style={{
              transform: `translate3d(${mouse.x * -18}px, ${mouse.y * -18 + scrollY * -0.05}px, 0)`,
              transition: "transform 700ms cubic-bezier(0.22,1,0.36,1)",
            }}
          >
            <div
              aria-hidden
              className="absolute -inset-10 -z-10 rounded-full blur-3xl"
              style={{
                background:
                  "radial-gradient(circle, rgba(220,39,39,0.22), transparent 65%)",
              }}
            />
            <img
              src={MONOGRAM}
              alt=""
              className="pointer-events-none absolute inset-0 h-full w-full select-none object-contain"
              draggable={false}
              style={{ animation: "zisto-float 6s ease-in-out infinite" }}
            />
            
            <StarRating />
          </div>
        </div>
      </div>

      {/* Scroll cue */}
      <div className="pointer-events-none absolute bottom-8 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2 text-[10px] font-bold uppercase tracking-[0.32em] text-[#222]/40">
        <span>scroll</span>
        <span className="relative block h-7 w-px overflow-hidden bg-[#222]/15">
          <span
            className="absolute inset-x-0 top-0 block h-1/2 bg-[#DC2727]"
            style={{ animation: "zisto-scrollcue 1.8s ease-in-out infinite" }}
          />
        </span>
      </div>
    </section>
  );
}

/* ================================================================== */
/*  SERVICES                                                          */
/* ================================================================== */
const SERVICES = [
  {
    n: "01",
    title: "NFC Κάρτες",
    body: "Custom σχεδιασμένες κάρτες που στέλνουν τον πελάτη κατευθείαν στο review ή στο menu, με ένα άγγιγμα.",
    span: "md:col-span-7",
    big: true,
  },
  {
    n: "02",
    title: "Smart Link",
    body: "Μια σελίδα φτιαγμένη στα χρώματα & τη ταυτότητα του μαγαζιού σου, με routing σε menu ή review.",
    span: "md:col-span-5",
  },
  {
    n: "03",
    title: "Ψηφιακό Μενού",
    body: "Δίγλωσσο, εύκολο στην πλοήγηση μενού — χωρίς ατέλειωτο scroll, με κατηγορίες σε ένα tap.",
    span: "md:col-span-5",
  },
  {
    n: "04",
    title: "Custom Branding",
    body: "Όνομα, λογότυπο, χρώματα — μια ταυτότητα φτιαγμένη στα μέτρα της κάθε επιχείρησης, όχι template.",
    span: "md:col-span-7",
    big: true,
  },
  {
    n: "05",
    title: "Ο δικός σου πίνακας",
    body: "Κάθε επιχείρηση αποκτά προσωπικό dashboard με live analytics, στατιστικά ανά τραπέζι και πλήρη διαχείριση των NFC καρτών της.",
    span: "md:col-span-12",
    big: true,
  },
];

function Services() {
  return (
    <section
      id="services"
      className="relative bg-white py-28 md:py-40"
    >
      <div className="mx-auto w-full max-w-[1400px] px-5 md:px-10">
        <Reveal>
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-[#DC2727]">
                Τι φτιάχνουμε
              </p>

              <h2 className="mt-5 max-w-[16ch] text-[10vw] font-black leading-[0.9] tracking-[-0.035em] text-[#222] md:text-[6.5vw] lg:text-[5.2vw]">
                Ένα ενιαίο kit, όχι σκόρπια κομμάτια.
              </h2>
            </div>

            <div className="hidden text-right text-[11px] font-bold uppercase tracking-[0.24em] text-[#222]/40 md:block">
              05 — Υπηρεσίες
            </div>
          </div>
        </Reveal>

        <div className="mt-16 grid grid-cols-1 gap-px overflow-hidden rounded-[6px] border border-black/10 bg-black/10 md:mt-24 md:grid-cols-12">
          {SERVICES.map((s, i) => (
            <ServiceCard
              key={s.n}
              s={s}
              i={i}
            />
          ))}
        </div>

        <DashboardHeroPreview />
      </div>
    </section>
  );
}

function DashboardHeroPreview() {
  return (
    <Reveal delay={200}>
      <section className="mt-28">
        <div className="mb-14 text-center">
          <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-[#DC2727]">
            Πίνακας
          </p>

          <h2 className="mt-5 text-[10vw] font-black leading-[0.9] tracking-[-0.04em] text-[#222] md:text-[5vw]">
            Όλα σε μία οθόνη.
          </h2>

          <p className="mx-auto mt-5 max-w-3xl text-[16px] leading-relaxed text-[#222]/60">
            Παρακολούθησε επισκέψεις, μετατροπές, κριτικές, μενού και
            την απόδοση κάθε NFC κάρτας σε πραγματικό χρόνο.
          </p>
        </div>

        <div className="relative mx-auto max-w-[1400px]">
          <div
            className="overflow-hidden rounded-[28px] border border-black/10 bg-white shadow-[0_60px_120px_-40px_rgba(0,0,0,0.25)] transition-all duration-700 hover:-translate-y-2 hover:shadow-[0_80px_160px_-40px_rgba(0,0,0,0.35)]"
            style={{
              transform:
                "perspective(2000px) rotateX(4deg)",
              transformOrigin: "center top",
            }}
          >
            <div className="flex items-center border-b border-black/10 px-6 py-4">
              <div className="flex gap-2">
                <div className="h-3 w-3 rounded-full bg-red-400" />
                <div className="h-3 w-3 rounded-full bg-yellow-400" />
                <div className="h-3 w-3 rounded-full bg-green-400" />
              </div>

              <p className="ml-5 font-mono text-[10px] text-[#222]/35">
                dashboard.zisto.app
              </p>
            </div>

            <img
              src="/images/dashboard-preview.png"
              alt="Προεπισκόπηση του Zisto dashboard"
              className="block h-auto w-full"
              draggable={false}
            />
          </div>
        </div>
      </section>
    </Reveal>
  );
}

function ServiceCard({
  s,
  i,
}: {
  s: (typeof SERVICES)[number];
  i: number;
}) {
  const { ref, on } =
    useReveal<HTMLDivElement>();

  return (
    <div
      ref={ref}
      className={`group relative overflow-hidden bg-white p-5 text-[#222] transition-colors duration-500 md:p-12 md:hover:text-white ${s.span} ${
        s.big
          ? "min-h-[210px] md:min-h-[320px]"
          : "min-h-[190px] md:min-h-[260px]"
      }`}
      style={{
        opacity: on ? 1 : 0,
        transform: on
          ? "translateY(0)"
          : "translateY(28px)",
        transition: `
          background-color 500ms ease,
          color 500ms ease,
          opacity 800ms cubic-bezier(0.22,1,0.36,1) ${
            i * 80
          }ms,
          transform 800ms cubic-bezier(0.22,1,0.36,1) ${
            i * 80
          }ms
        `,
      }}
    >
      {/* Desktop hover only */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 origin-bottom-left scale-y-0 bg-[#DC2727] transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] md:group-hover:scale-y-100"
        style={{
          mixBlendMode: "normal",
          opacity: 0.9,
        }}
      />

      <div className="relative z-10 flex h-full flex-col justify-between gap-5 md:gap-8">
        <div className="flex items-start">
          <span className="font-mono text-[10px] font-bold uppercase tracking-[0.28em] md:text-[11px]">
            {s.n}
          </span>
        </div>

        <div>
          <h3
            className={`font-black leading-[0.95] tracking-[-0.02em] ${
              s.big
                ? "text-[7.5vw] md:text-[4vw]"
                : "text-[7vw] md:text-[2.6vw]"
            }`}
          >
            {s.title}
          </h3>

          <p className="mt-3 max-w-md text-[13px] leading-relaxed text-[#222]/60 transition-colors duration-500 md:mt-4 md:text-[15px] md:group-hover:text-white/75">
            {s.body}
          </p>
        </div>
      </div>
    </div>
  );
}

/* ================================================================== */
/*  HOW IT WORKS                                                      */
/* ================================================================== */
const STEPS = [
  {
    n: "01",
    title: "Ο πελάτης κάνει tap",
    body: "Ακουμπάει το κινητό στην κάρτα πάνω στο τραπέζι — καμία εφαρμογή, κανένα login.",
  },
  {
    n: "02",
    title: "Ανοίγει η δική σου σελίδα",
    body: "Το smart link σου εμφανίζεται αμέσως, με το λογότυπο & τα χρώματά σου.",
  },
  {
    n: "03",
    title: "Διαλέγει menu ή review",
    body: "Δύο καθαρά κουμπιά. Ο πελάτης αφήνει αξιολόγηση σε δευτερόλεπτα.",
  },
];

function HowItWorks() {
  const [active, setActive] = useState(1);

  useEffect(() => {
    const t = setInterval(() => {
      setActive((n) => (n % 3) + 1);
    }, 3200);
    return () => clearInterval(t);
  }, []);

  const setStep = (n: number) => setActive(n);

  return (
    <section id="how" className="relative overflow-hidden bg-[#222] py-28 text-white md:py-40">
      {/* Background giant number */}
      <div
        aria-hidden
        className="pointer-events-none absolute -left-6 top-24 select-none font-black leading-none tracking-[-0.06em] text-white/[0.04]"
        style={{ fontSize: "40vw" }}
      >
        0{active}
      </div>

      <div className="relative mx-auto w-full max-w-[1400px] px-5 md:px-10">
        <Reveal>
          <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-[#DC2727]">
            Πώς δουλεύει
          </p>
          <h2 className="mt-5 max-w-[18ch] text-[10vw] font-black leading-[0.9] tracking-[-0.035em] md:text-[6vw] lg:text-[4.8vw]">
            Από το τραπέζι στ' αστέρια, σε τρία βήματα.
          </h2>
        </Reveal>

        <div className="mt-16 grid grid-cols-1 items-start gap-16 md:mt-24 lg:grid-cols-12 lg:gap-20">
          {/* Steps */}
          <div className="lg:col-span-7">
            <ul>
              {STEPS.map((s, i) => {
                const isActive = active === i + 1;
                return (
                  <li key={s.n}>
                    <button
                      type="button"
                      onClick={() => setStep(i + 1)}
                      className="group relative flex w-full items-start gap-6 border-t border-white/10 py-8 text-left transition-colors md:gap-10 md:py-10"
                    >
                      {/* progress accent */}
                      <span
                        aria-hidden
                        className="absolute left-0 top-0 h-[2px] bg-[#DC2727] transition-all duration-700"
                        style={{ width: isActive ? "100%" : "0%" }}
                      />
                      <span
                        className={`font-mono text-[13px] font-bold tracking-[0.2em] transition-colors ${
                          isActive ? "text-[#DC2727]" : "text-white/40"
                        }`}
                      >
                        {s.n}
                      </span>
                      <div className="flex-1">
                        <h3
                          className={`text-[7vw] font-black leading-[0.95] tracking-[-0.025em] transition-colors md:text-[3.4vw] lg:text-[2.8vw] ${
                            isActive ? "text-white" : "text-white/35"
                          }`}
                        >
                          {s.title}
                        </h3>
                        <div className="mt-3 min-h-[66px] max-w-md md:min-h-[72px]">
                          <p
                            className={`text-[14px] leading-relaxed transition-opacity duration-500 md:text-[15px] ${
                              isActive
                                ? "opacity-90"
                                : "pointer-events-none opacity-0"
                            } text-white/70`}
                            aria-hidden={!isActive}
                          >
                            {s.body}
                          </p>
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
              <li className="border-t border-white/10" />
            </ul>
          </div>

          {/* Phone (sticky-ish) */}
          <div className="lg:col-span-5">
            <div className="lg:sticky lg:top-28">
              <PhoneDemo scene={active} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function PhoneDemo({ scene }: { scene: number }) {
  return (
    <div className="relative mx-auto flex w-full max-w-[300px] justify-center">
      <div
        aria-hidden
        className="absolute -inset-10 -z-10 rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(220,39,39,0.18), transparent 65%)",
        }}
      />
      <div
        className="relative h-[560px] w-[280px] overflow-hidden rounded-[42px] border-[10px] border-black bg-white shadow-[0_40px_80px_-20px_rgba(0,0,0,0.55)]"
        style={{ animation: "zisto-float 7s ease-in-out infinite" }}
      >
        {/* Notch */}
        <div className="absolute left-1/2 top-2 z-20 h-5 w-24 -translate-x-1/2 rounded-full bg-black" />

        {/* Scenes */}
        <Scene active={scene === 1}>
          <div className="relative flex flex-col items-center gap-6">
            <div className="relative grid h-24 w-24 place-items-center">
              <span
                aria-hidden
                className="absolute inset-0 rounded-full border-2 border-[#DC2727]"
                style={{ animation: "zisto-ripple 1.6s ease-out infinite" }}
              />
              <span
                aria-hidden
                className="absolute inset-0 rounded-full border-2 border-[#DC2727]"
                style={{ animation: "zisto-ripple 1.6s ease-out .5s infinite" }}
              />
              <svg width="46" height="46" viewBox="0 0 24 24" fill="none">
                <path d="M6 8c3 2 3 6 0 8" stroke="#222" strokeWidth="1.6" strokeLinecap="round" />
                <path d="M10 5c5 3 5 11 0 14" stroke="#222" strokeWidth="1.6" strokeLinecap="round" />
                <path d="M14 2c7 4 7 16 0 20" stroke="#DC2727" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </div>
            <p className="text-[10px] font-bold uppercase tracking-[0.28em] text-[#222]/50">
              tap to continue
            </p>
          </div>
        </Scene>

        <Scene active={scene === 2}>
          <div className="flex w-full flex-col items-center gap-5 px-6 text-center">
            <img src={MONOGRAM} alt="" className="h-12 w-auto" draggable={false} />
            <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-[#222]/60">
              το Μαγαζί σου
            </p>
            <div className="mt-2 flex w-full flex-col gap-3">
              <span className="w-full rounded-md bg-[#222] px-4 py-3 text-[12px] font-bold text-white">
                📋 Δείτε το μενού
              </span>
              <span className="w-full rounded-md border border-[#222]/20 px-4 py-3 text-[12px] font-bold text-[#222]">
                ⭐ Αφήστε αξιολόγηση
              </span>
            </div>
          </div>
        </Scene>

        <Scene active={scene === 3}>
          <div className="flex flex-col items-center gap-5 px-6 text-center">
            <div className="flex gap-1.5">
              {[0, 1, 2, 3, 4].map((i) => (
                <svg
                  key={i}
                  width="22"
                  height="22"
                  viewBox="0 0 20 20"
                  fill="#DC2727"
                  style={{
                    animation: `zisto-pop 1.6s ${i * 120}ms ease-in-out infinite`,
                  }}
                >
                  <path d="M10 1l2.6 5.9 6.4.6-4.8 4.3 1.4 6.3L10 15l-5.6 3.1 1.4-6.3L1 7.5l6.4-.6z" />
                </svg>
              ))}
            </div>
            <p className="text-[13px] leading-relaxed text-[#222]/70">
              Ένα review μέσα σε δευτερόλεπτα.
            </p>
          </div>
        </Scene>
      </div>
    </div>
  );
}

function Scene({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center px-4 pt-8"
      style={{
        opacity: active ? 1 : 0,
        transform: active ? "translateY(0)" : "translateY(12px)",
        transition: "opacity 500ms ease, transform 600ms cubic-bezier(0.22,1,0.36,1)",
        pointerEvents: active ? "auto" : "none",
      }}
    >
      {children}
    </div>
  );
}

/* ================================================================== */
/*  CASE STUDY                                                        */
/* ================================================================== */

function CaseStudy() {
  const sectionRef = useRef<HTMLElement | null>(
    null,
  );

  const [scrollProgress, setScrollProgress] =
    useState(0);

  useEffect(() => {
    function handleScroll() {
      const section = sectionRef.current;

      if (!section) return;

      const rect =
        section.getBoundingClientRect();

      const scrollableDistance =
        section.offsetHeight -
        window.innerHeight;

      if (scrollableDistance <= 0) {
        setScrollProgress(0);
        return;
      }

      const progress = Math.min(
        1,
        Math.max(
          0,
          -rect.top / scrollableDistance,
        ),
      );

      setScrollProgress(progress);
    }

    handleScroll();

    window.addEventListener(
      "scroll",
      handleScroll,
      {
        passive: true,
      },
    );

    return () => {
      window.removeEventListener(
        "scroll",
        handleScroll,
      );
    };
  }, []);

  const handY =
    170 - scrollProgress * 220;

  const handScale =
    0.96 + scrollProgress * 0.08;

  const handRotate =
    -1.5 + scrollProgress * 3;

  const spatialBackground =
    "linear-gradient(to bottom, #222222 0%, #222222 30%, #202020 42%, #181818 58%, #0D0D0D 78%, #000000 100%)";

  return (
    <>
      {/* MOBILE — static */}
      <section
        id="case"
        className="relative h-[82svh] w-full overflow-hidden bg-[#222222] md:hidden"
      >
        <div
          className="absolute inset-0"
          style={{
            background:
              spatialBackground,
          }}
        />

        <img
          src="/images/zisto-hand.png"
          alt="Zisto NFC card"
          draggable={false}
          className="pointer-events-none absolute left-[40%] top-[49%] w-[195vw] max-w-none -translate-x-1/2 -translate-y-1/2 select-none"
          style={{
            filter:
              "drop-shadow(0 30px 35px rgba(0,0,0,0.32))",
          }}
        />
      </section>

      {/* DESKTOP — parallax + card shine */}
      <section
        ref={sectionRef}
        id="case-desktop"
        className="relative hidden h-[200vh] w-full bg-[#222222] md:block"
      >
        <div className="sticky top-0 h-screen w-full overflow-hidden [perspective:1200px]">

          <div
            className="absolute inset-0"
            style={{
              background:
                spatialBackground,
            }}
          />

          {/* HAND + CARD LAYER */}
          <div
            className="pointer-events-none absolute left-[42%] top-[56%] w-[108vw] max-w-none select-none will-change-transform lg:w-[96vw]"
            style={{
              transform: `
                translate3d(
                  -50%,
                  calc(-50% + ${handY}px),
                  100px
                )
                scale(${handScale})
                rotateZ(${handRotate}deg)
              `,
              transformOrigin:
                "50% 70%",
              filter:
                "drop-shadow(0 45px 45px rgba(0,0,0,0.38))",
            }}
          >
            <img
              src="/images/zisto-hand.png"
              alt="Zisto NFC card"
              draggable={false}
              className="block w-full"
            />
          </div>
        </div>
      </section>
    </>
  );
}

/* ================================================================== */
/*  CONFIGURATOR                                                     */
/* ================================================================== */

/* ================================================================== */
/*  FOOTER                                                            */
/* ================================================================== */
function Footer() {
  const [mouse, setMouse] = useState({ x: 0, y: 0 });
  return (
    <footer
      id="contact"
      className="relative flex min-h-screen flex-col overflow-hidden bg-[#222] text-white"
      onMouseMove={(e) => {
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        setMouse({
          x: (e.clientX - r.left) / r.width - 0.5,
          y: (e.clientY - r.top) / r.height - 0.5,
        });
      }}
    >
      {/* Steam elements */}

      {/* Red glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[60%]"
        style={{
          background:
            "radial-gradient(70% 70% at 50% 100%, rgba(220,39,39,0.28), transparent 65%)",
        }}
      />

      <div className="relative flex flex-1 flex-col items-center justify-center px-5 py-24 text-center md:px-10">
        <Reveal>
          <p className="text-[11px] font-bold uppercase tracking-[0.32em] text-[#DC2727]">
            Έτοιμος να ξεκινήσεις;
          </p>
        </Reveal>

        <Reveal delay={120}>
          <h2 className="mt-8 text-[14vw] font-black leading-[0.86] tracking-[-0.04em] md:text-[9vw] lg:text-[7.5vw]">
            Ζέστανε την
            <br />
            <span className="text-[#DC2727]">παρουσία</span> σου.
          </h2>
        </Reveal>

        <Reveal delay={280}>
          <div className="mt-14">
            <Magnetic strength={0.35}>
              <a
                href="mailto:zisto.gr@gmail.com"
                className="group inline-flex items-center gap-4 rounded-full bg-white px-8 py-5 text-[15px] font-bold tracking-[-0.01em] text-[#222] shadow-[0_30px_60px_-15px_rgba(220,39,39,0.5)] transition-all duration-300 hover:bg-[#DC2727] hover:text-white"
              >
                <span className="h-2 w-2 rounded-full bg-[#DC2727] transition-colors group-hover:bg-white" />
                zisto.gr@gmail.com
                <span className="transition-transform duration-300 group-hover:translate-x-1">→</span>
              </a>
            </Magnetic>
          </div>
        </Reveal>

        <Reveal delay={420}>
          <img
            src={WORDMARKWHITE}
            alt="Zisto"
            className="mt-20 h-10 w-auto opacity-90 md:h-14"
            draggable={false}
          />
        </Reveal>
      </div>

      <div className="relative mx-auto flex w-full max-w-[1400px] flex-wrap items-center justify-between gap-3 border-t border-white/10 px-5 py-6 text-[10px] font-bold uppercase tracking-[0.24em] text-white/40 md:px-10">
        <span>© 2026 Zisto</span>
      
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <span>
            Ένα άγγιγμα. Όλη η εικόνα σου.
          </span>

          <a
            href="/#/privacy"
            className="transition-colors duration-300 hover:text-white"
          >
            Πολιτική Απορρήτου
          </a>
        
          <a
            href="/#/cookies"
            className="transition-colors duration-300 hover:text-white"
          >
            Πολιτική Cookies
          </a>

          <a
            href="/#/payments"
            className="transition-colors duration-300 hover:text-white"
          >
            Πολιτική Πληρωμών
          </a>
        
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(
                new Event(
                  "zisto-open-cookie-settings",
                ),
              );
            }}
            className="transition-colors duration-300 hover:text-white"
          >
            Ρυθμίσεις cookies
          </button>
        </div>
      </div>
    </footer>
  );
}

/* ================================================================== */
/*  LOGIN PAGE                                                        */
/* ================================================================== */

function LoginPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);

    useEffect(() => {
      let active = true;
    
      async function checkExistingSession() {
        const {
          data: { session },
        } = await supabase.auth.getSession();
    
        if (!active || !session) {
          return;
        }
    
        await redirectLoggedInUser(session.access_token);
      }
    
      checkExistingSession();
    
      return () => {
        active = false;
      };
    }, []);

    async function redirectLoggedInUser(accessToken: string) {
    try {
      const response = await fetch("/api/admin/clients?view=me", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        cache: "no-store",
      });
  
      const result = await response.json();
  
      if (response.ok && result.isAdmin) {
        window.location.hash = "/admin";
        return;
      }
  
      window.location.hash = "/dashboard";
    } catch (error) {
      console.error("Role check failed:", error);
  
      window.location.hash = "/dashboard";
    }
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    try {
      setLoading(true);
      setLoginError(null);

    const { data, error } =
      await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
    
    if (error) {
      throw error;
    }
    
    if (!data.session) {
      throw new Error("No session returned after login");
    }
    
    await redirectLoggedInUser(
      data.session.access_token,
    );
      
    } catch (error) {
      console.error("Login failed:", error);

      const message =
        error instanceof Error
          ? error.message
          : "";

      const normalizedMessage =
        message.toLowerCase();

      if (
        normalizedMessage.includes(
          "invalid login credentials",
        )
      ) {
        setLoginError(
          "Το email ή ο κωδικός δεν είναι σωστός.",
        );
      } else if (
        normalizedMessage.includes(
          "invalid api key",
        ) ||
        normalizedMessage.includes(
          "api key",
        )
      ) {
        setLoginError(
          "Υπάρχει πρόβλημα με τη σύνδεση του Preview στο Supabase (API key).",
        );
      } else if (message) {
        setLoginError(
          `Σφάλμα σύνδεσης: ${message}`,
        );
      } else {
        setLoginError(
          "Δεν ήταν δυνατή η σύνδεση.",
        );
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="relative min-h-screen overflow-hidden bg-white font-sans text-[#222]">
      {/* Background grid */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.035]"
        style={{
          backgroundImage:
            "linear-gradient(to right, #222 1px, transparent 1px), linear-gradient(to bottom, #222 1px, transparent 1px)",
          backgroundSize: "72px 72px",
          maskImage:
            "radial-gradient(ellipse at center, black 30%, transparent 78%)",
        }}
      />

      {/* Red glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(220,39,39,0.20), transparent 68%)",
        }}
      />

      <header className="relative z-10 mx-auto flex h-20 w-full max-w-[1400px] items-center justify-between px-5 md:px-10">
        <a href="/#/" aria-label="Επιστροφή στην αρχική">
          <img
            src={WORDMARK}
            alt="Zisto"
            className="h-7 w-auto"
            draggable={false}
          />
        </a>

        <a
          href="/#/"
          className="group inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-[#222]/60 transition-colors hover:text-[#222]"
        >
          <span className="transition-transform duration-300 group-hover:-translate-x-1">
            ←
          </span>
          Αρχική
        </a>
      </header>

      <div className="relative z-10 mx-auto grid min-h-[calc(100vh-80px)] w-full max-w-[1400px] grid-cols-1 items-center gap-16 px-5 pb-16 pt-8 md:px-10 lg:grid-cols-12">
        <section className="lg:col-span-7">
          <Reveal delay={60}>
            <div className="inline-flex items-center gap-2 rounded-full border border-black/10 bg-white/80 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.24em] text-[#222]/60 backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-[#DC2727]" />
              Client portal
            </div>
          </Reveal>

          <h1 className="mt-8 font-black leading-[0.84] tracking-[-0.05em]">
            <Reveal
              delay={140}
              as="span"
              className="block text-[16vw] sm:text-[12vw] lg:text-[8vw] xl:text-[8rem]"
            >
              Welcome
            </Reveal>

            <Reveal
              delay={260}
              as="span"
              className="block text-[16vw] text-[#DC2727] sm:text-[12vw] lg:text-[8vw] xl:text-[8rem]"
            >
              back.
            </Reveal>

            <Reveal
              delay={380}
              as="span"
              className="block text-[16vw] sm:text-[12vw] lg:text-[8vw] xl:text-[8rem]"
            >
              Συνέχισε.
            </Reveal>
          </h1>

          <Reveal delay={500}>
            <p className="mt-8 max-w-xl text-[15px] leading-relaxed text-[#222]/60 md:text-[17px]">
              Συνδέσου για να δεις τα πραγματικά δεδομένα, τις κάρτες και την
              απόδοση της επιχείρησής σου.
            </p>
          </Reveal>
        </section>

        <Reveal delay={300} className="lg:col-span-5">
          <section className="relative overflow-hidden rounded-[28px] border border-black/10 bg-white p-6 shadow-[0_40px_100px_-35px_rgba(34,34,34,0.28)] md:p-9">
            <div
              aria-hidden
              className="pointer-events-none absolute right-0 top-0 h-40 w-40 -translate-y-1/2 translate-x-1/2 rounded-full bg-[#DC2727]/15 blur-3xl"
            />

            <div className="relative">
              <img
                src={MONOGRAM}
                alt=""
                className="h-12 w-auto"
                draggable={false}
              />

              <p className="mt-8 text-[10px] font-bold uppercase tracking-[0.26em] text-[#DC2727]">
                Καλώς ήρθες πίσω
              </p>

              <h2 className="mt-3 text-[38px] font-black leading-[0.94] tracking-[-0.04em]">
                Μπες στο
                <br />
                dashboard σου.
              </h2>
              
              <form onSubmit={handleSubmit} className="mt-10">
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#222]/45">
                    Email
                  </span>
              
                  <input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    autoComplete="email"
                    placeholder="name@business.gr"
                    className="mt-3 w-full border-0 border-b border-black/15 bg-transparent px-0 py-4 text-[16px] font-medium text-[#222] outline-none transition-colors placeholder:text-[#222]/25 focus:border-[#DC2727]"
                  />
                </label>
              
                <label className="mt-8 block">
                  <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#222]/45">
                    Κωδικός
                  </span>
              
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      required
                      autoComplete="current-password"
                      placeholder="••••••••"
                      className="mt-3 w-full border-0 border-b border-black/15 bg-transparent px-0 py-4 pr-20 text-[16px] font-medium text-[#222] outline-none transition-colors placeholder:text-[#222]/25 focus:border-[#DC2727]"
                    />
              
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      className="absolute bottom-4 right-0 text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/45 transition-colors hover:text-[#DC2727]"
                    >
                      {showPassword ? "Απόκρυψη" : "Εμφάνιση"}
                    </button>
                  </div>
                </label>
              
                <button
                  type="submit"
                  disabled={loading}
                  className="group mt-10 flex w-full items-center justify-between rounded-full bg-[#222] px-6 py-4 text-[12px] font-bold uppercase tracking-[0.18em] text-white transition-all duration-300 hover:bg-[#DC2727] disabled:cursor-wait disabled:opacity-60"
                >
                  <span>{loading ? "Γίνεται σύνδεση..." : "Σύνδεση"}</span>
                  <span className="transition-transform duration-300 group-hover:translate-x-1">
                    →
                  </span>
                </button>
              
                {loginError && (
                  <p className="mt-5 rounded-[10px] bg-red-50 px-4 py-3 text-center text-[12px] font-semibold text-red-700">
                    {loginError}
                  </p>
                )}
              
                <div className="mt-7 border-t border-black/8 pt-6 text-center">
                  <p className="mt-2 text-[11px] leading-relaxed text-[#222]/45">
                    Η πρόσβαση δημιουργείται μόνο μέσω προσωπικής πρόσκλησης από το Zisto.
                  </p>
                </div>
              </form>
            </div>
          </section>
        </Reveal>
      </div>

    </main>
  );
}

/* ================================================================== */
/*  INVITATION SETUP PAGE                                             */
/* ================================================================== */

function InvitationSetupPage() {
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const invitationSessionRef = useRef<{
    access_token: string;
    refresh_token: string;
  } | null>(null);

  useEffect(() => {
    let active = true;

    async function initializeInvitation() {
      try {
        const {
          data: { session },
          error,
        } = await supabase.auth.getSession();

        if (error) {
          throw error;
        }

        if (!session) {
          throw new Error(
            "Η πρόσκληση δεν είναι έγκυρη ή έχει λήξει. Ζήτησε νέα πρόσκληση από το Zisto.",
          );
        }

        invitationSessionRef.current = {
          access_token: session.access_token,
          refresh_token: session.refresh_token,
        };

        if (active) {
          setFullName(
            typeof session.user.user_metadata?.full_name === "string"
              ? session.user.user_metadata.full_name
              : "",
          );
          setSessionReady(true);
        }
      } catch (error) {
        if (active) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Δεν ήταν δυνατή η επιβεβαίωση της πρόσκλησης.",
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    initializeInvitation();

    return () => {
      active = false;
    };
  }, []);

  const handleInvitationSetup = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();

    try {
      setSaving(true);
      setErrorMessage(null);

      if (password.length < 8) {
        throw new Error(
          "Ο κωδικός πρέπει να περιέχει τουλάχιστον 8 χαρακτήρες.",
        );
      }

      if (password !== confirmPassword) {
        throw new Error("Οι δύο κωδικοί δεν ταιριάζουν.");
      }

      let {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session && invitationSessionRef.current) {
        const {
          data,
          error: restoreSessionError,
        } = await supabase.auth.setSession(
          invitationSessionRef.current,
        );

        if (restoreSessionError) {
          throw restoreSessionError;
        }

        session = data.session;
      }

      if (!session) {
        throw new Error(
          "Η συνεδρία της πρόσκλησης χάθηκε. Άνοιξε ξανά τον σύνδεσμο πρόσκλησης και προσπάθησε πάλι.",
        );
      }

      invitationSessionRef.current = {
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      };

      const { error } = await supabase.auth.updateUser({
        password,
        data: {
          full_name: fullName.trim(),
          onboarding_completed: true,
        },
      });

      if (error) {
        throw error;
      }

      const businessId =
        typeof session.user.user_metadata?.business_id === "string"
          ? session.user.user_metadata.business_id
          : "";

      const acceptanceResponse =
        await fetch(
          "/api/admin/invitations",
          {
            method: "PATCH",
            headers: {
              "Content-Type":
                "application/json",
              Authorization:
                `Bearer ${session.access_token}`,
            },
            body: JSON.stringify({
              action: "accept",
              business_id: businessId,
            }),
          },
        );

      if (!acceptanceResponse.ok) {
        const acceptanceResult =
          await acceptanceResponse
            .json()
            .catch(() => null);

        throw new Error(
          acceptanceResult?.error ??
            "Ο λογαριασμός δημιουργήθηκε, αλλά δεν ολοκληρώθηκε η πρόσκληση. Προσπάθησε ξανά.",
        );
      }

      const dashboardUrl = businessId
        ? `https://www.zisto.app/#/dashboard?business=${encodeURIComponent(businessId)}`
        : "https://www.zisto.app/#/dashboard";

      window.location.replace(dashboardUrl);
    } catch (error) {
      console.error("Invitation setup failed:", error);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Δεν ήταν δυνατή η ολοκλήρωση της πρόσκλησης.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden bg-[#F6F6F4] px-5 py-12 font-sans text-[#222]">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-36 -top-36 h-[520px] w-[520px] rounded-full bg-[#DC2727]/15 blur-3xl"
      />

      <section className="relative w-full max-w-[620px] rounded-[28px] border border-black/10 bg-white p-7 shadow-[0_40px_100px_-35px_rgba(34,34,34,0.28)] md:p-11">
        <img
          src={WORDMARK}
          alt="Zisto"
          className="h-7 w-auto"
          draggable={false}
        />

        <p className="mt-10 text-[10px] font-bold uppercase tracking-[0.26em] text-[#DC2727]">
          Accept invitation
        </p>

        <h1 className="mt-4 text-[44px] font-black leading-[0.9] tracking-[-0.045em] md:text-[62px]">
          Καλώς ήρθες
          <br />
          στο Zisto.
        </h1>

        <p className="mt-6 max-w-lg text-[14px] leading-relaxed text-[#222]/55">
          Ολοκλήρωσε το προφίλ σου και δημιούργησε τον προσωπικό σου κωδικό.
        </p>

        {loading && (
          <div className="mt-10 h-24 animate-pulse rounded-[16px] bg-[#F3F3F1]" />
        )}

        {!loading && errorMessage && !sessionReady && (
          <div className="mt-9 rounded-[14px] border border-red-200 bg-red-50 p-5 text-[13px] font-semibold leading-relaxed text-red-700">
            {errorMessage}
          </div>
        )}

        {!loading && sessionReady && (
          <form onSubmit={handleInvitationSetup} className="mt-10">
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#222]/45">
                Ονοματεπώνυμο
              </span>
              <input
                type="text"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                required
                autoComplete="name"
                className="mt-3 w-full border-0 border-b border-black/15 bg-transparent px-0 py-4 text-[16px] font-semibold outline-none focus:border-[#DC2727]"
              />
            </label>

            <label className="mt-8 block">
              <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#222]/45">
                Νέος κωδικός
              </span>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  autoComplete="new-password"
                  placeholder="Τουλάχιστον 8 χαρακτήρες"
                  className="mt-3 w-full border-0 border-b border-black/15 bg-transparent px-0 py-4 pr-24 text-[16px] font-semibold outline-none placeholder:text-[#222]/20 focus:border-[#DC2727]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute bottom-4 right-0 text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/40"
                >
                  {showPassword ? "Απόκρυψη" : "Εμφάνιση"}
                </button>
              </div>
            </label>

            <label className="mt-8 block">
              <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#222]/45">
                Επιβεβαίωση κωδικού
              </span>
              <input
                type={showPassword ? "text" : "password"}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
                autoComplete="new-password"
                className="mt-3 w-full border-0 border-b border-black/15 bg-transparent px-0 py-4 text-[16px] font-semibold outline-none focus:border-[#DC2727]"
              />
            </label>

            {errorMessage && (
              <p className="mt-6 rounded-[12px] bg-red-50 px-4 py-3 text-[12px] font-semibold text-red-700">
                {errorMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={saving}
              className="group mt-10 flex w-full items-center justify-between rounded-full bg-[#222] px-6 py-4 text-[11px] font-bold uppercase tracking-[0.18em] text-white transition hover:bg-[#DC2727] disabled:opacity-60"
            >
              <span>
                {saving ? "Ολοκλήρωση..." : "Ολοκλήρωση λογαριασμού"}
              </span>
              <span>→</span>
            </button>
          </form>
        )}
      </section>
    </main>
  );
}

/* ================================================================== */
/*  DASHBOARD DATA                                                    */
/* ================================================================== */

type AnalyticsEvent = {
  event_name: string;
  source: string;
  session_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};

type DailyActivity = {
  date: string;
  page_views: number;
  menu_opens: number;
  review_clicks: number;
};

type NfcCard = {
  id: string;
  landing_page_id: string;
  name: string;
  card_type: "nfc" | "qr" | "nfc_qr";
  public_token: string;
  placement: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  landing_page_name: string | null;
  location_name: string | null;
  tracking_url: string;

  analytics: {
    total_taps: number;
    menu_opens: number;
    review_clicks: number;
    unique_visitors: number;
    last_used_at: string | null;
  };
};

function roundedQrSvg(modules: { size: number; get(row: number, column: number): number }) {
  const size = modules.size;
  const margin = 4;
  const total = size + margin * 2;
  const pixels = total * 16;
  const finders = [[0, 0], [size - 7, 0], [0, size - 7]];
  const dark = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < size && y < size && Boolean(modules.get(y, x));
  const parts: string[] = [];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!dark(x, y) || finders.some(([fx, fy]) => x >= fx && x < fx + 7 && y >= fy && y < fy + 7)) {
        continue;
      }

      const top = dark(x, y - 1);
      const right = dark(x + 1, y);
      const bottom = dark(x, y + 1);
      const left = dark(x - 1, y);
      const tl = top || left ? 0 : 0.45;
      const tr = top || right ? 0 : 0.45;
      const br = bottom || right ? 0 : 0.45;
      const bl = bottom || left ? 0 : 0.45;

      parts.push(`M${x + tl} ${y}H${x + 1 - tr}Q${x + 1} ${y} ${x + 1} ${y + tr}V${y + 1 - br}Q${x + 1} ${y + 1} ${x + 1 - br} ${y + 1}H${x + bl}Q${x} ${y + 1} ${x} ${y + 1 - bl}V${y + tl}Q${x} ${y} ${x + tl} ${y}Z`);
    }
  }

  const finderSvg = finders.map(([x, y]) =>
    `<g transform="translate(${x} ${y})"><rect width="7" height="7" rx="1.8"/><rect x="1" y="1" width="5" height="5" rx="1" fill="white"/><rect x="2" y="2" width="3" height="3" rx=".8"/></g>`,
  ).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${pixels}" viewBox="0 0 ${total} ${total}"><rect width="100%" height="100%" fill="white"/><g transform="translate(${margin} ${margin})" fill="black"><path d="${parts.join("")}"/>${finderSvg}</g></svg>`;
}

async function qrPngFromSvg(svgUrl: string) {
  const image = new Image();
  image.src = svgUrl;
  await image.decode();

  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not export QR as PNG");
  context.drawImage(image, 0, 0);
  return canvas.toDataURL("image/png");
}

function TableQrCode({ card }: { card: NfcCard }) {
  const [images, setImages] = useState<{ png: string; svg: string } | null>(null);
  const [generating, setGenerating] = useState(false);
  const [failed, setFailed] = useState(false);

  async function generateQr() {
    setGenerating(true);
    setFailed(false);
    try {
      const qr = await import("qrcode");
      const url = `https://zisto.app/q/${encodeURIComponent(card.public_token)}`;
      const matrix = qr.create(url, { errorCorrectionLevel: "M" }).modules;
      const svg = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(roundedQrSvg(matrix))}`;
      const png = await qrPngFromSvg(svg);
      setImages({ png, svg });
    } catch {
      setFailed(true);
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => void generateQr()}
        disabled={generating || !card.public_token || !card.tracking_url}
        className="flex w-full items-center gap-3 rounded-xl border border-black/10 p-4 text-left transition hover:border-[#222] hover:bg-[#F6F6F4] disabled:opacity-50"
      >
        <TableQr size={18} aria-hidden="true" />
        {generating ? "Δημιουργία QR…" : "Generate QR"}
      </button>
      {failed && <p role="alert" className="mt-2 text-sm text-red-700">Δεν δημιουργήθηκε το QR. Δοκίμασε ξανά.</p>}
      {images && (
        <div className="mt-3 rounded-xl border border-black/10 p-4">
          <img src={images.png} alt={`QR για ${card.name}`} width={192} height={192} className="mx-auto" />
          <div className="flex flex-wrap justify-center gap-3">
            <a href={images.png} download={`zisto-${card.id}-qr.png`} className="rounded-lg border border-black/10 px-4 py-2 text-sm font-semibold">Λήψη PNG</a>
            <a href={images.svg} download={`zisto-${card.id}-qr.svg`} className="rounded-lg border border-black/10 px-4 py-2 text-sm font-semibold">Λήψη SVG</a>
          </div>
        </div>
      )}
    </div>
  );
}

type CardsResponse = {
  business_id: string;
  cards: NfcCard[];
};

type AnalyticsResponse = {
  business_id: string;
  membership_role: "owner" | "manager" | "staff";
  business: {
    name: string;
    location_name: string | null;
    dashboard_modules: DashboardModule[];
    profile_image_url: string | null;
  };
  subscription: {
    id: string;
    billing_email: string | null;
    amount_cents: number;
    currency: string;
    vat_rate: number;
    billing_interval_months: number;
    billing_status:
      | "draft"
      | "active"
      | "past_due"
      | "cancelled";
    access_status:
      | "active"
      | "grace_period"
      | "suspended";
    starts_at: string;
    next_billing_at: string | null;
    payment_due_at: string | null;
    grace_until: string | null;
    last_paid_at: string | null;
    notes: string | null;
    stripe_customer_id: string | null;
    stripe_subscription_id: string | null;
    cancel_at_period_end: boolean;
    cancellation_requested_at: string | null;
  } | null;
  totals: {
    page_views_today: number;
    page_views_week: number;
    page_views_month: number;
    unique_visitors_today: number;
    unique_visitors_week: number;
    unique_visitors_month: number;
    menu_opens_today: number;
    review_clicks_today: number;
    menu_conversion_rate: number;
    review_conversion_rate: number;
  };
  sources: {
    nfc: number;
    qr: number;
    direct: number;
    unknown: number;
  };
  daily_activity: DailyActivity[];
  recent_activity: AnalyticsEvent[];
  selection_activity?: {
    days: number;
    cart_opens: number;
    selection_sessions: number;
    items_added: number;
    items_removed: number;
    groups_created: number;
    group_joins: number;
    waiter_views: number;
    top_products: {id: string; name: string; additions: number}[];
  } | null;
  appointments: {
    today: number;
    week: number;
    month: number;
    cancelled_month: number;
    upcoming_7_days: number;
    busiest_hour: number | null;
    daily_activity: {
      date: string;
      count: number;
    }[];
  } | null;
};

type BillingSetupPayload = {
  error:
    | "subscription_setup_required"
    | "subscription_pending_owner_activation";
  message: string;
  membership_role:
    | "owner"
    | "manager"
    | "staff"
    | null;
  subscription: NonNullable<
    AnalyticsResponse["subscription"]
  >;
  business: {
    id: string;
    name: string;
    dashboard_modules: DashboardModule[];
  };
};

class AnalyticsRequestError extends Error {
  status: number;
  payload: Record<string, unknown> | null;

  constructor(
    status: number,
    message: string,
    payload: Record<string, unknown> | null = null,
  ) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

async function fetchAnalytics(
  accessToken: string,
  businessId?: string | null,
  signal?: AbortSignal,
): Promise<AnalyticsResponse> {
  const query = businessId
    ? `?business_id=${encodeURIComponent(businessId)}`
    : "";

  const response = await fetch(`/api/analytics${query}`, {
    
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    cache: "no-store",
    signal,
  });

  if (response.status === 401) {
    await supabase.auth.signOut();
    window.location.hash = "/login";
    throw new Error("Session expired");
  }

  if (!response.ok) {
    let message = `Analytics request failed: ${response.status}`;
    let payload: Record<string, unknown> | null = null;

    try {
      payload = await response.json();
      message =
        typeof payload?.error === "string"
          ? payload.error
          : message;
    } catch {
      // Keep the fallback message.
    }

    throw new AnalyticsRequestError(
      response.status,
      message,
      payload,
    );
  }

  return response.json();
}

const numberFormatter = new Intl.NumberFormat("el-GR");
const percentFormatter = new Intl.NumberFormat("el-GR", {
  maximumFractionDigits: 1,
});

function formatMoney(
  cents: number,
  currency = "EUR",
) {
  return new Intl.NumberFormat("el-GR", {
    style: "currency",
    currency,
  }).format(cents / 100);
}

function intervalLabel(months: number) {
  if (months === 1) return "Κάθε μήνα";
  if (months === 3) return "Κάθε 3 μήνες";
  if (months === 6) return "Κάθε 6 μήνες";
  if (months === 12) return "Κάθε χρόνο";
  return `Κάθε ${months} μήνες`;
}

function formatEventName(eventName: string) {
  const names: Record<string, string> = {
    page_view: "Επίσκεψη στη σελίδα",
    menu_open: "Άνοιγμα μενού",
    review_click: "Review click",
    wifi_open: "Άνοιγμα Wi-Fi",
    social_open: "Άνοιγμα social",
    cart_open: "Άνοιγμα επιλογών",
    cart_add: "Προσθήκη στις επιλογές",
    cart_remove: "Αφαίρεση από τις επιλογές",
    cart_clear: "Άδειασμα επιλογών",
    cart_waiter_view: "Προβολή στον σερβιτόρο",
    group_create: "Δημιουργία παρέας",
    group_join: "Συμμετοχή σε παρέα",
    group_close: "Κλείσιμο παρέας",
    group_leave: "Αποχώρηση από παρέα",
  };

  return names[eventName] ?? eventName;
}

function formatSource(source: string) {
  const sources: Record<string, string> = {
    nfc: "NFC",
    qr: "QR code",
    direct: "Direct",
    unknown: "Άγνωστο",
  };

  return sources[source] ?? source;
}

/* ================================================================== */
/*  DASHBOARD COMPONENTS                                              */
/* ================================================================== */

function DashboardMetric({
  label,
  value,
  change,
  note,
  index,
}: {
  label: string;
  value: number | string;
  change: string;
  note: string;
  index: number;
}) {
  return (
    <article
      className={`relative min-h-[260px] overflow-hidden rounded-[20px] border p-6 md:p-8 ${
        index === 0
          ? "border-[#222] bg-[#222] text-white"
          : "border-black/10 bg-white text-[#222]"
      }`}
    >
      {index === 0 && (
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full blur-3xl"
          style={{
            background:
              "radial-gradient(circle, rgba(220,39,39,0.55), transparent 66%)",
          }}
        />
      )}

      <div className="relative flex h-full flex-col justify-between">
        <div className="flex items-start justify-between gap-4">
          <p
            className={`text-[10px] font-bold uppercase tracking-[0.22em] ${
              index === 0 ? "text-white/55" : "text-[#222]/45"
            }`}
          >
            {label}
          </p>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[9px] font-bold uppercase tracking-[0.12em] ${
              change.startsWith("-")
                ? "bg-red-100 text-red-600"
                : "bg-green-100 text-green-700"
            }`}
          >
            {change}
          
            {change.startsWith("-") ? (
              <svg
                viewBox="0 0 16 16"
                className="h-3 w-3"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M8 3v10M4 9l4 4 4-4"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <svg
                viewBox="0 0 16 16"
                className="h-3 w-3"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M8 13V3M4 7l4-4 4 4"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </span>
        </div>

        <div className="mt-14">
          <p className="text-[15vw] font-black leading-none tracking-[-0.06em] sm:text-[10vw] md:text-[6vw] lg:text-[4.2vw]">
            <MetricValue value={value} />
          </p>

          <p
            className={`mt-4 text-[11px] leading-relaxed ${
              index === 0 ? "text-white/45" : "text-[#222]/40"
            }`}
          >
            {note}
          </p>
        </div>
      </div>
    </article>
  );
}

function DashboardChart({ data }: { data: DailyActivity[] }) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const dayFormatter = new Intl.DateTimeFormat("el-GR", {
    weekday: "short",
  });

  const chartData = data.map((item) => {
    const date = new Date(`${item.date}T12:00:00`);

    return {
      isoDate: item.date,
      day: dayFormatter.format(date).replace(".", ""),
      date: String(date.getDate()),
      value: item.page_views,
      menu: item.menu_opens,
      reviews: item.review_clicks,
    };
  });

  const maxValue = Math.max(1, ...chartData.map((item) => item.value));
  const totalViews = chartData.reduce((sum, item) => sum + item.value, 0);
  const activeItem =
    activeIndex !== null ? chartData[activeIndex] : null;

  return (
    <section className="rounded-[20px] border border-black/10 bg-white p-6 md:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-[#DC2727]">
            Δραστηριότητα
          </p>

          <h2 className="mt-3 text-[28px] font-black tracking-[-0.04em] md:text-[38px]">
            Τελευταίες 7 ημέρες
          </h2>
        </div>

        <div className="text-right">
          <p className="text-[32px] font-black tracking-[-0.04em]">
            <CountUp value={totalViews} />
          </p>

          <p className="text-[10px] uppercase tracking-[0.2em] text-[#222]/40">
            επισκέψεις
          </p>
        </div>
      </div>

      <div className="relative mt-12">
        {activeItem && (
          <div
            className="pointer-events-none absolute top-0 z-20 w-[160px] -translate-x-1/2 rounded-[12px] bg-[#222] p-3 text-white shadow-[0_18px_40px_-18px_rgba(0,0,0,0.6)]"
            style={{
              left: `${(((activeIndex ?? 0) + 0.5) / chartData.length) * 100}%`,
              transform: "translate(-50%, -115%)",
            }}
          >
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/50">
              {new Intl.DateTimeFormat("el-GR", {
                day: "numeric",
                month: "short",
              }).format(new Date(`${activeItem.isoDate}T12:00:00`))}
            </p>

            <p className="mt-2 text-[18px] font-black">
              {activeItem.value} επισκέψεις
            </p>

            <div className="mt-3 space-y-1 text-[10px] text-white/65">
              <p className="flex justify-between gap-4">
                <span>Ανοίγματα μενού</span>
                <strong className="text-white">{activeItem.menu}</strong>
              </p>

              <p className="flex justify-between gap-4">
                <span>Κλικ για κριτική</span>
                <strong className="text-white">{activeItem.reviews}</strong>
              </p>
            </div>
          </div>
        )}

        <div className="flex h-[260px] items-end gap-2 md:gap-3">
          {chartData.map((item, index) => {
            const height =
              item.value === 0 ? 3 : Math.max(12, (item.value / maxValue) * 100);
            const isActive = activeIndex === index;

            return (
              <button
                key={item.isoDate}
                type="button"
                onMouseEnter={() => setActiveIndex(index)}
                onMouseLeave={() => setActiveIndex(null)}
                onFocus={() => setActiveIndex(index)}
                onBlur={() => setActiveIndex(null)}
                className="group relative flex h-full flex-1 items-end outline-none"
                aria-label={`${item.isoDate}, ${item.value} επισκέψεις`}
              >
                <span
                  className={`block w-full origin-bottom rounded-t-[5px] transition-all duration-300 ${
                    isActive
                      ? "bg-[#DC2727]"
                      : "bg-[#222] group-hover:bg-[#DC2727]"
                  }`}
                  style={{
                    height: `${height}%`,
                    opacity: item.value === 0 ? 0.12 : 1,
                    transform: isActive ? "scaleY(1.03)" : "scaleY(1)",
                  }}
                />
              </button>
            );
          })}
        </div>

        <div
          className="mt-5 grid gap-2 md:gap-3"
          style={{
            gridTemplateColumns: `repeat(${Math.max(chartData.length, 1)}, minmax(0, 1fr))`,
          }}
        >
          {chartData.map((item, index) => {
            const isActive = activeIndex === index;

            return (
              <button
                key={`${item.isoDate}-label`}
                type="button"
                onMouseEnter={() => setActiveIndex(index)}
                onMouseLeave={() => setActiveIndex(null)}
                onFocus={() => setActiveIndex(index)}
                onBlur={() => setActiveIndex(null)}
                className="flex min-w-0 flex-col items-center gap-1 outline-none"
              >
                <span
                  className={`text-[9px] font-bold uppercase tracking-[0.08em] transition-colors ${
                    isActive ? "text-[#DC2727]" : "text-[#222]/30"
                  }`}
                >
                  {item.day}
                </span>

                <span
                  className={`grid h-7 w-7 place-items-center rounded-full text-[10px] font-bold transition-all duration-300 ${
                    isActive
                      ? "bg-[#DC2727] text-white"
                      : "text-[#222]/55"
                  }`}
                >
                  {item.date}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function BusinessHealth({
  analytics,
}: {
  analytics: AnalyticsResponse | null;
}) {
  const sevenDayMenuOpens =
    analytics?.daily_activity.reduce(
      (sum, item) => sum + item.menu_opens,
      0,
    ) ?? 0;

  const sevenDayReviewClicks =
    analytics?.daily_activity.reduce(
      (sum, item) => sum + item.review_clicks,
      0,
    ) ?? 0;

  const smartLinkOnline = (analytics?.totals.page_views_month ?? 0) > 0;
  const menuActive = sevenDayMenuOpens > 0;
  const trackingActive = (analytics?.totals.unique_visitors_month ?? 0) > 0;
  const nfcOrQrActive =
    ((analytics?.sources.nfc ?? 0) + (analytics?.sources.qr ?? 0)) > 0;

  const reviewRate = analytics?.totals.review_conversion_rate ?? 0;

  const healthScore = Math.min(
    100,
    (smartLinkOnline ? 30 : 0) +
      (menuActive ? 25 : 0) +
      (trackingActive ? 20 : 0) +
      (nfcOrQrActive ? 15 : (analytics?.sources.direct ?? 0) > 0 ? 5 : 0) +
      Math.min(10, Math.round(reviewRate)),
  );

  const healthMessage =
    healthScore >= 85
      ? "Η ψηφιακή εμπειρία λειτουργεί πολύ καλά."
      : healthScore >= 65
        ? "Η βασική εμπειρία λειτουργεί σωστά. Υπάρχει περιθώριο βελτίωσης."
        : "Χρειάζονται περισσότερα δεδομένα ή ενεργοποίηση επιπλέον καναλιών.";

  const statusItems = [
    {
      label: "Smart link online",
      active: smartLinkOnline,
    },
    {
      label: "Μενού ενεργό",
      active: menuActive,
    },
    {
      label: "Παρακολούθηση στατιστικών",
      active: trackingActive,
    },
    {
      label: "NFC / QR traffic",
      active: nfcOrQrActive,
    },
    {
      label: `${sevenDayReviewClicks} κλικ για κριτική / 7 ημέρες`,
      active: sevenDayReviewClicks > 0,
    },
  ];

  return (
    <section className="relative overflow-hidden rounded-[20px] bg-[#DC2727] p-6 text-white md:p-8">
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-28 -right-28 h-72 w-72 rounded-full border-[50px] border-white/10"
      />

      <div className="relative">
        <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-white/60">
          Business health
        </p>

        <div className="mt-6 flex items-end gap-3">
          <span className="text-[84px] font-black leading-none tracking-[-0.07em]">
            {healthScore}
          </span>
          <span className="mb-2 text-[20px] font-bold text-white/45">/100</span>
        </div>

        <p className="mt-4 max-w-xs text-[14px] leading-relaxed text-white/75">
          {healthMessage}
        </p>

        <div className="mt-8 flex flex-col gap-3 text-[12px] font-semibold">
          {statusItems.map((item) => (
            <p key={item.label} className="flex items-center gap-3">
              <span
                className={`grid h-5 w-5 place-items-center rounded-full text-[10px] ${
                  item.active
                    ? "bg-white text-[#DC2727]"
                    : "border border-white/30 text-white/55"
                }`}
              >
                {item.active ? "✓" : "–"}
              </span>
              <span className={item.active ? "text-white" : "text-white/55"}>
                {item.label}
              </span>
            </p>
          ))}
        </div>
      </div>
    </section>
  );
}

function RecentActivity({ events }: { events: AnalyticsEvent[] }) {
  return (
    <section className="rounded-[20px] border border-black/10 bg-white p-6 md:p-8">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-[#DC2727]">
            Live feed
          </p>
          <h2 className="mt-3 text-[28px] font-black tracking-[-0.04em]">
            Πρόσφατη δραστηριότητα
          </h2>
        </div>

        <span className="flex items-center gap-2 text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#DC2727]" />
          Live
        </span>
      </div>

      <div className="mt-8">
        {events.length === 0 ? (
          <p className="py-8 text-[13px] text-[#222]/40">
            Δεν υπάρχει ακόμη δραστηριότητα.
          </p>
        ) : (
          events.map((item, index) => (
            <div
              key={`${item.created_at}-${item.event_name}-${index}`}
              className={`grid grid-cols-[60px_1fr_auto] items-center gap-4 py-4 ${
                index !== 0 ? "border-t border-black/8" : ""
              }`}
            >
              <span className="font-mono text-[11px] font-bold text-[#222]/35">
                {new Intl.DateTimeFormat("el-GR", {
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: false,
                  timeZone: "Europe/Athens",
                }).format(new Date(item.created_at))}
              </span>

              <span className="text-[13px] font-bold text-[#222]">
                {formatEventName(item.event_name)}
              </span>

              <span className="text-right text-[10px] text-[#222]/35">
                {formatSource(item.source)}
              </span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}


/* ================================================================== */
/*  DASHBOARD PAGE                                                    */
/* ================================================================== */
function AnalyticsTab({
  analytics,
}: {
  analytics: AnalyticsResponse;
}) {
  const enabledModules =
    analytics.business.dashboard_modules ?? [];

  const menuEnabled =
    enabledModules.includes("menu");
  const reviewsEnabled =
    enabledModules.includes("reviews");
  const nfcEnabled =
    enabledModules.includes("nfc");
  const appointmentsEnabled =
    enabledModules.includes("appointments");

  const totalSources =
    analytics.sources.nfc +
    analytics.sources.qr +
    analytics.sources.direct +
    analytics.sources.unknown;

  const sourceItems = [
    {
      label: "NFC",
      value: analytics.sources.nfc,
    },
    {
      label: "QR",
      value: analytics.sources.qr,
    },
    {
      label: "Άμεση επίσκεψη",
      value: analytics.sources.direct,
    },
    {
      label: "Άγνωστο",
      value: analytics.sources.unknown,
    },
  ];

  const useAppointmentChart =
    appointmentsEnabled &&
    !menuEnabled &&
    !nfcEnabled &&
    Boolean(
      analytics.appointments
        ?.daily_activity,
    );

  const chartData =
    useAppointmentChart &&
    analytics.appointments
      ? analytics.appointments.daily_activity.map(
          (item) => ({
            date: item.date,
            value: item.count,
          }),
        )
      : analytics.daily_activity.map(
          (item) => ({
            date: item.date,
            value: item.page_views,
          }),
        );

  const maxDailyViews = Math.max(
    ...chartData.map(
      (item) => item.value,
    ),
    1,
  );

  const contextualMetric = (() => {
    if (
      appointmentsEnabled &&
      analytics.appointments
    ) {
      return {
        label: "Ραντεβού εβδομάδας",
        value: analytics.appointments.week,
        note: `${analytics.appointments.upcoming_7_days} επόμενες 7 ημέρες`,
      };
    }

    if (menuEnabled) {
      return {
        label: "Conversion μενού",
        value: `${percentFormatter.format(analytics.totals.menu_conversion_rate)}%`,
        note: `${analytics.totals.menu_opens_today} ανοίγματα σήμερα`,
      };
    }

    if (reviewsEnabled) {
      return {
        label: "Conversion κριτικών",
        value: `${percentFormatter.format(analytics.totals.review_conversion_rate)}%`,
        note: `${analytics.totals.review_clicks_today} κλικ σήμερα`,
      };
    }

    return {
      label: "Μοναδικοί επισκέπτες",
      value:
        analytics.totals.unique_visitors_month,
      note: "Τρέχων μήνας",
    };
  })();

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: "Επισκέψεις σήμερα",
            value:
              analytics.totals.page_views_today,
            note: `${analytics.totals.unique_visitors_today} μοναδικοί`,
          },
          {
            label: "Επισκέψεις εβδομάδας",
            value:
              analytics.totals.page_views_week,
            note: `${analytics.totals.unique_visitors_week} μοναδικοί`,
          },
          {
            label: "Επισκέψεις μήνα",
            value:
              analytics.totals.page_views_month,
            note: `${analytics.totals.unique_visitors_month} μοναδικοί`,
          },
          contextualMetric,
        ].map((item, index) => (
          <article
            key={item.label}
            className={`min-h-[190px] rounded-[20px] border p-6 ${
              index === 0
                ? "border-[#222] bg-[#222] text-white"
                : "border-black/10 bg-white text-[#222]"
            }`}
          >
            <p
              className={`text-[9px] font-bold uppercase tracking-[0.2em] ${
                index === 0
                  ? "text-white/45"
                  : "text-[#222]/35"
              }`}
            >
              {item.label}
            </p>

            <p className="mt-8 text-[44px] font-black leading-none tracking-[-0.05em]">
              <MetricValue value={item.value} />
            </p>

            <p
              className={`mt-5 text-[11px] ${
                index === 0
                  ? "text-white/45"
                  : "text-[#222]/40"
              }`}
            >
              {item.note}
            </p>
          </article>
        ))}
      </section>

      <section className={`grid grid-cols-1 gap-6 ${
        nfcEnabled
          ? "xl:grid-cols-12"
          : ""
      }`}>
        <article className={`rounded-[22px] border border-black/10 bg-white p-6 md:p-8 ${
          nfcEnabled
            ? "xl:col-span-8"
            : ""
        }`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
                Δραστηριότητα
              </p>

              <h2 className="mt-3 text-[28px] font-black tracking-[-0.04em]">
                {useAppointmentChart
                  ? "Ραντεβού τελευταίων 7 ημερών"
                  : "Επισκέψεις τελευταίων 7 ημερών"}
              </h2>
            </div>

            <span className="rounded-full bg-[#F6F6F4] px-4 py-2 text-[9px] font-bold uppercase tracking-[0.15em] text-[#222]/40">
              Live δεδομένα
            </span>
          </div>

          <div className="mt-10 flex h-[280px] items-end gap-3 md:gap-5">
            {chartData.map(
              (item) => {
                const height =
                  item.value === 0
                    ? 4
                    : Math.max(
                        12,
                        (item.value /
                          maxDailyViews) *
                          100,
                      );

                return (
                  <div
                    key={item.date}
                    className="flex min-w-0 flex-1 flex-col items-center justify-end"
                  >
                    <span className="mb-3 text-[10px] font-bold text-[#222]/40">
                      {item.value}
                    </span>

                    <div className="flex h-[210px] w-full items-end rounded-[8px] bg-[#F1F1EF]">
                      <div
                        className="w-full rounded-[8px] bg-[#222] transition-all duration-500"
                        style={{
                          height: `${height}%`,
                        }}
                      />
                    </div>

                    <span className="mt-4 text-[9px] font-bold uppercase text-[#222]/35">
                      {new Intl.DateTimeFormat(
                        "el-GR",
                        {
                          weekday: "short",
                          timeZone:
                            "Europe/Athens",
                        },
                      ).format(
                        new Date(
                          `${item.date}T12:00:00`,
                        ),
                      )}
                    </span>
                  </div>
                );
              },
            )}
          </div>
        </article>

        {nfcEnabled && (
          <article className="rounded-[22px] border border-black/10 bg-white p-6 md:p-8 xl:col-span-4">
            <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
              Πηγές επισκεψιμότητας
            </p>

            <h2 className="mt-3 text-[28px] font-black tracking-[-0.04em]">
              Από πού έρχονται
            </h2>

            <div className="mt-8 space-y-6">
              {sourceItems.map((source) => {
                const percentage =
                  totalSources > 0
                    ? (source.value /
                        totalSources) *
                      100
                    : 0;

                return (
                  <div key={source.label}>
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-bold">
                        {source.label}
                      </span>

                      <span className="text-[11px] font-bold text-[#222]/40">
                        <CountUp value={source.value} />{" "}
                        ·{" "}
                        <CountUp value={percentage} fractionDigits={1} />
                        %
                      </span>
                    </div>

                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#EEEEEC]">
                      <div
                        className="h-full rounded-full bg-[#DC2727] transition-all duration-500"
                        style={{
                          width: `${percentage}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </article>
        )}
      </section>

      {(menuEnabled || reviewsEnabled) && (
        <section className={`grid grid-cols-1 gap-6 ${
          menuEnabled && reviewsEnabled
            ? "md:grid-cols-2"
            : ""
        }`}>
          {menuEnabled && (
            <article className="rounded-[22px] border border-black/10 bg-white p-6 md:p-8">
              <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
                Conversion μενού
              </p>

              <div className="mt-6 flex items-end justify-between gap-4">
                <p className="text-[54px] font-black leading-none tracking-[-0.06em]">
                  <CountUp value={analytics.totals.menu_conversion_rate} fractionDigits={1} />
                  %
                </p>

                <p className="text-right text-[11px] leading-relaxed text-[#222]/40">
                  {
                    analytics.totals
                      .menu_opens_today
                  }{" "}
                  ανοίγματα σήμερα
                </p>
              </div>

              <div className="mt-8 h-3 overflow-hidden rounded-full bg-[#EEEEEC]">
                <div
                  className="h-full rounded-full bg-[#222]"
                  style={{
                    width: `${Math.min(
                      analytics.totals
                        .menu_conversion_rate,
                      100,
                    )}%`,
                  }}
                />
              </div>
            </article>
          )}

          {reviewsEnabled && (
            <article className="rounded-[22px] border border-black/10 bg-[#DC2727] p-6 text-white md:p-8">
              <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-white/50">
                Conversion κριτικών
              </p>

              <div className="mt-6 flex items-end justify-between gap-4">
                <p className="text-[54px] font-black leading-none tracking-[-0.06em]">
                  <CountUp value={analytics.totals.review_conversion_rate} fractionDigits={1} />
                  %
                </p>

                <p className="text-right text-[11px] leading-relaxed text-white/55">
                  {
                    analytics.totals
                      .review_clicks_today
                  }{" "}
                  κλικ σήμερα
                </p>
              </div>

              <div className="mt-8 h-3 overflow-hidden rounded-full bg-white/20">
                <div
                  className="h-full rounded-full bg-white"
                  style={{
                    width: `${Math.min(
                      analytics.totals
                        .review_conversion_rate,
                      100,
                    )}%`,
                  }}
                />
              </div>
            </article>
          )}
        </section>
      )}

      {appointmentsEnabled &&
        analytics.appointments && (
          <section className="rounded-[22px] border border-black/10 bg-white p-6 md:p-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
                  Ραντεβού
                </p>
                <h2 className="mt-3 text-[28px] font-black tracking-[-0.04em]">
                  Απόδοση προγράμματος
                </h2>
              </div>

              <span className="rounded-full bg-[#F6F6F4] px-4 py-2 text-[9px] font-bold uppercase tracking-[0.15em] text-[#222]/45">
                Πραγματικά δεδομένα
              </span>
            </div>

            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {[
                {
                  label: "Σήμερα",
                  value:
                    analytics.appointments.today,
                },
                {
                  label: "Αυτή την εβδομάδα",
                  value:
                    analytics.appointments.week,
                },
                {
                  label: "Αυτόν τον μήνα",
                  value:
                    analytics.appointments.month,
                },
                {
                  label: "Ακυρώσεις μήνα",
                  value:
                    analytics.appointments
                      .cancelled_month,
                },
                {
                  label: "Δημοφιλέστερη ώρα",
                  value:
                    analytics.appointments
                      .busiest_hour === null
                      ? "—"
                      : `${String(
                          analytics.appointments
                            .busiest_hour,
                        ).padStart(2, "0")}:00`,
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-[18px] bg-[#F6F6F4] p-5"
                >
                  <p className="text-[9px] font-bold uppercase tracking-[0.15em] text-[#222]/35">
                    {item.label}
                  </p>
                  <p className="mt-4 text-[30px] font-black tracking-[-0.04em]">
                    <MetricValue value={item.value} />
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

+      {menuEnabled && analytics.selection_activity && (
        <section className="rounded-[22px] border border-black/10 bg-white p-6 md:p-8">
          <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">Τελευταίες 7 ημέρες</p>
          <h2 className="mt-3 text-[28px] font-black tracking-[-0.04em]">Οι επιλογές των πελατών</h2>
          <p className="mt-2 text-[12px] text-[#222]/50">Ενδιαφέρον στον κατάλογο. Οι επιλογές δεν αποτελούν επιβεβαιωμένες παραγγελίες ή πωλήσεις.</p>
          <dl className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              {label:"Προσθήκες προϊόντων",value:analytics.selection_activity.items_added},
              {label:"Επισκέψεις με επιλογές",value:analytics.selection_activity.selection_sessions},
              {label:"Παρέες που δημιουργήθηκαν",value:analytics.selection_activity.groups_created},
              {label:"Προβολές στον σερβιτόρο",value:analytics.selection_activity.waiter_views},
            ].map(item=>(
              <div key={item.label} className="rounded-[16px] bg-[#F6F6F4] p-4">
                <dt className="text-[11px] text-[#222]/50">{item.label}</dt>
                <dd className="mt-3 text-[30px] font-black"><CountUp value={item.value} /></dd>
              </div>
            ))}
          </dl>
          <h3 className="mt-8 text-[15px] font-bold">Προϊόντα με τις περισσότερες προσθήκες</h3>
          {analytics.selection_activity.top_products.length === 0 ? (
            <p className="mt-3 text-[12px] text-[#222]/45">Δεν έχουν καταγραφεί ακόμη επιλογές προϊόντων.</p>
          ) : (
            <ol className="mt-3 divide-y divide-black/10">
              {analytics.selection_activity.top_products.map(product=>(
                <li key={product.id} className="flex items-center justify-between gap-4 py-3 text-[13px]">
                  <span>{product.name}</span><span className="shrink-0 font-bold"><CountUp value={product.additions} /> προσθήκες</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
      <RecentActivity
        events={analytics.recent_activity}
      />
    </div>
  );
}

function ReviewsTab({
  analytics,
}: {
  analytics: AnalyticsResponse;
}) {
  const sevenDayPageViews =
    analytics.daily_activity.reduce(
      (sum, item) =>
        sum + item.page_views,
      0,
    );

  const sevenDayReviewClicks =
    analytics.daily_activity.reduce(
      (sum, item) =>
        sum + item.review_clicks,
      0,
    );

  const reviewOpportunity = Math.max(
    0,
    sevenDayPageViews -
      sevenDayReviewClicks,
  );

  const sevenDayConversion =
    sevenDayPageViews > 0
      ? Number(
          (
            (sevenDayReviewClicks /
              sevenDayPageViews) *
            100
          ).toFixed(1),
        )
      : 0;

  const reviewEvents =
    analytics.recent_activity.filter(
      (event) =>
        event.event_name ===
        "review_click",
    );

  const maxDailyReviewClicks =
    Math.max(
      ...analytics.daily_activity.map(
        (item) =>
          item.review_clicks,
      ),
      1,
    );

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label:
              "Κλικ για κριτική σήμερα",
            value:
              analytics.totals
                .review_clicks_today,
            note:
              "Μεταβάσεις προς Google Review",
          },
          {
            label:
              "Conversion σήμερα",
            value: `${percentFormatter.format(analytics.totals.review_conversion_rate)}%`,
            note:
              "Clicks ανά σημερινή επίσκεψη",
          },
          {
            label:
              "Clicks 7 ημερών",
            value:
              sevenDayReviewClicks,
            note: `${sevenDayPageViews} συνολικές επισκέψεις`,
          },
          {
            label:
              "Χαμένες ευκαιρίες",
            value:
              reviewOpportunity,
            note:
              "Επισκέψεις χωρίς review click",
          },
        ].map((item, index) => (
          <article
            key={item.label}
            className={`min-h-[190px] rounded-[20px] border p-6 ${
              index === 1
                ? "border-[#DC2727] bg-[#DC2727] text-white"
                : "border-black/10 bg-white text-[#222]"
            }`}
          >
            <p
              className={`text-[9px] font-bold uppercase tracking-[0.2em] ${
                index === 1
                  ? "text-white/50"
                  : "text-[#222]/35"
              }`}
            >
              {item.label}
            </p>

            <p className="mt-8 text-[44px] font-black leading-none tracking-[-0.05em]">
              <MetricValue value={item.value} />
            </p>

            <p
              className={`mt-5 text-[11px] ${
                index === 1
                  ? "text-white/55"
                  : "text-[#222]/40"
              }`}
            >
              {item.note}
            </p>
          </article>
        ))}
      </section>

      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <article className="rounded-[22px] border border-black/10 bg-white p-6 md:p-8 xl:col-span-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
                Review performance
              </p>

              <h2 className="mt-3 text-[28px] font-black tracking-[-0.04em]">
                Κλικ για κριτική τελευταίων 7 ημερών
              </h2>
            </div>

            <span className="rounded-full bg-[#F6F6F4] px-4 py-2 text-[9px] font-bold uppercase tracking-[0.15em] text-[#222]/40">
              <CountUp value={sevenDayConversion} fractionDigits={1} />
              % conversion
            </span>
          </div>

          <div className="mt-10 flex h-[280px] items-end gap-3 md:gap-5">
            {analytics.daily_activity.map(
              (item) => {
                const height =
                  item.review_clicks === 0
                    ? 4
                    : Math.max(
                        12,
                        (item.review_clicks /
                          maxDailyReviewClicks) *
                          100,
                      );

                return (
                  <div
                    key={item.date}
                    className="flex min-w-0 flex-1 flex-col items-center justify-end"
                  >
                    <span className="mb-3 text-[10px] font-bold text-[#222]/40">
                      {
                        item.review_clicks
                      }
                    </span>

                    <div className="flex h-[210px] w-full items-end rounded-[8px] bg-[#F1F1EF]">
                      <div
                        className="w-full rounded-[8px] bg-[#DC2727] transition-all duration-500"
                        style={{
                          height: `${height}%`,
                        }}
                      />
                    </div>

                    <span className="mt-4 text-[9px] font-bold uppercase text-[#222]/35">
                      {new Intl.DateTimeFormat(
                        "el-GR",
                        {
                          weekday:
                            "short",
                          timeZone:
                            "Europe/Athens",
                        },
                      ).format(
                        new Date(
                          `${item.date}T12:00:00`,
                        ),
                      )}
                    </span>
                  </div>
                );
              },
            )}
          </div>
        </article>

        <article className="relative overflow-hidden rounded-[22px] bg-[#222] p-6 text-white md:p-8 xl:col-span-4">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-[#DC2727]/35 blur-3xl"
          />

          <div className="relative">
            <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-white/45">
              Review opportunity
            </p>

            <p className="mt-8 text-[72px] font-black leading-none tracking-[-0.07em]">
              <CountUp value={reviewOpportunity} />
            </p>

            <h2 className="mt-5 text-[25px] font-black leading-tight tracking-[-0.04em]">
              επισκέψεις χωρίς review click.
            </h2>

            <p className="mt-5 text-[12px] leading-relaxed text-white/50">
              Η μέτρηση δείχνει πόσοι
              επισκέπτες δεν προχώρησαν
              προς τη σελίδα αξιολόγησης
              τις τελευταίες 7 ημέρες.
            </p>

            <div className="mt-10 h-2 overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-[#DC2727]"
                style={{
                  width: `${Math.min(
                    sevenDayConversion,
                    100,
                  )}%`,
                }}
              />
            </div>

            <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.16em] text-white/40">
              <CountUp value={sevenDayConversion} fractionDigits={1} />
              % ολοκλήρωσαν την ενέργεια
            </p>
          </div>
        </article>
      </section>

      <section className="rounded-[22px] border border-black/10 bg-white p-6 md:p-8">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
              Live activity
            </p>

            <h2 className="mt-3 text-[28px] font-black tracking-[-0.04em]">
              Πρόσφατα review clicks
            </h2>
          </div>

          <span className="flex items-center gap-2 text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/35">
            <span className="h-2 w-2 animate-pulse rounded-full bg-[#DC2727]" />
            Live
          </span>
        </div>

        <div className="mt-8">
          {reviewEvents.length === 0 ? (
            <div className="rounded-[16px] bg-[#F6F6F4] px-6 py-12 text-center">
              <p className="text-[32px]">
                ☆
              </p>

              <p className="mt-4 text-[14px] font-bold">
                Δεν υπάρχει ακόμη
                review click.
              </p>

              <p className="mx-auto mt-2 max-w-md text-[12px] leading-relaxed text-[#222]/40">
                Μόλις κάποιος επισκέπτης
                πατήσει το κουμπί
                αξιολόγησης, η ενέργεια θα
                εμφανιστεί εδώ αυτόματα.
              </p>
            </div>
          ) : (
            reviewEvents.map(
              (event, index) => (
                <div
                  key={`${event.created_at}-${index}`}
                  className={`grid grid-cols-[70px_1fr_auto] items-center gap-4 py-4 ${
                    index !== 0
                      ? "border-t border-black/8"
                      : ""
                  }`}
                >
                  <span className="font-mono text-[11px] font-bold text-[#222]/35">
                    {new Intl.DateTimeFormat(
                      "el-GR",
                      {
                        hour:
                          "2-digit",
                        minute:
                          "2-digit",
                        hour12:
                          false,
                        timeZone:
                          "Europe/Athens",
                      },
                    ).format(
                      new Date(
                        event.created_at,
                      ),
                    )}
                  </span>

                  <div>
                    <p className="text-[13px] font-bold">
                      Άνοιγμα Google Review
                    </p>

                    <p className="mt-1 text-[10px] text-[#222]/35">
                      {typeof event.metadata
                        ?.destination ===
                      "string"
                        ? event.metadata
                            .destination
                        : "Σελίδα αξιολόγησης"}
                    </p>
                  </div>

                  <span className="rounded-full bg-[#DC2727]/10 px-3 py-1.5 text-[9px] font-bold uppercase tracking-[0.12em] text-[#DC2727]">
                    {formatSource(
                      event.source,
                    )}
                  </span>
                </div>
              ),
            )
          )}
        </div>
      </section>
    </div>
  );
}

function MenuTab({
  analytics,
}: {
  analytics: AnalyticsResponse;
}) {
  const sevenDayPageViews =
    analytics.daily_activity.reduce(
      (sum, item) => sum + item.page_views,
      0,
    );

  const sevenDayMenuOpens =
    analytics.daily_activity.reduce(
      (sum, item) => sum + item.menu_opens,
      0,
    );

  const menuOpportunity = Math.max(
    0,
    sevenDayPageViews - sevenDayMenuOpens,
  );

  const sevenDayConversion =
    sevenDayPageViews > 0
      ? Number(
          (
            (sevenDayMenuOpens /
              sevenDayPageViews) *
            100
          ).toFixed(1),
        )
      : 0;

  const menuEvents =
    analytics.recent_activity.filter(
      (event) =>
        event.event_name === "menu_open",
    );

  const maxDailyMenuOpens = Math.max(
    ...analytics.daily_activity.map(
      (item) => item.menu_opens,
    ),
    1,
  );

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: "Ανοίγματα σήμερα",
            value:
              analytics.totals
                .menu_opens_today,
            note:
              "Μεταβάσεις προς το ψηφιακό μενού",
          },
          {
            label: "Conversion σήμερα",
            value: `${percentFormatter.format(analytics.totals.menu_conversion_rate)}%`,
            note:
              "Ανοίγματα ανά σημερινή επίσκεψη",
          },
          {
            label: "Ανοίγματα 7 ημερών",
            value: sevenDayMenuOpens,
            note: `${sevenDayPageViews} συνολικές επισκέψεις`,
          },
          {
            label: "Δεν άνοιξαν μενού",
            value: menuOpportunity,
            note:
              "Επισκέψεις χωρίς menu open",
          },
        ].map((item, index) => (
          <article
            key={item.label}
            className={`min-h-[190px] rounded-[20px] border p-6 ${
              index === 1
                ? "border-[#222] bg-[#222] text-white"
                : "border-black/10 bg-white text-[#222]"
            }`}
          >
            <p
              className={`text-[9px] font-bold uppercase tracking-[0.2em] ${
                index === 1
                  ? "text-white/50"
                  : "text-[#222]/35"
              }`}
            >
              {item.label}
            </p>

            <p className="mt-8 text-[44px] font-black leading-none tracking-[-0.05em]">
              <MetricValue value={item.value} />
            </p>

            <p
              className={`mt-5 text-[11px] ${
                index === 1
                  ? "text-white/55"
                  : "text-[#222]/40"
              }`}
            >
              {item.note}
            </p>
          </article>
        ))}
      </section>

      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <article className="rounded-[22px] border border-black/10 bg-white p-6 md:p-8 xl:col-span-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
                Menu performance
              </p>

              <h2 className="mt-3 text-[28px] font-black tracking-[-0.04em]">
                Ανοίγματα μενού τελευταίων 7 ημερών
              </h2>
            </div>

            <span className="rounded-full bg-[#F6F6F4] px-4 py-2 text-[9px] font-bold uppercase tracking-[0.15em] text-[#222]/40">
              <CountUp value={sevenDayConversion} fractionDigits={1} />
              % conversion
            </span>
          </div>

          <div className="mt-10 flex h-[280px] items-end gap-3 md:gap-5">
            {analytics.daily_activity.map(
              (item) => {
                const height =
                  item.menu_opens === 0
                    ? 4
                    : Math.max(
                        12,
                        (item.menu_opens /
                          maxDailyMenuOpens) *
                          100,
                      );

                return (
                  <div
                    key={item.date}
                    className="flex min-w-0 flex-1 flex-col items-center justify-end"
                  >
                    <span className="mb-3 text-[10px] font-bold text-[#222]/40">
                      {item.menu_opens}
                    </span>

                    <div className="flex h-[210px] w-full items-end rounded-[8px] bg-[#F1F1EF]">
                      <div
                        className="w-full rounded-[8px] bg-[#222] transition-all duration-500"
                        style={{
                          height: `${height}%`,
                        }}
                      />
                    </div>

                    <span className="mt-4 text-[9px] font-bold uppercase text-[#222]/35">
                      {new Intl.DateTimeFormat(
                        "el-GR",
                        {
                          weekday: "short",
                          timeZone:
                            "Europe/Athens",
                        },
                      ).format(
                        new Date(
                          `${item.date}T12:00:00`,
                        ),
                      )}
                    </span>
                  </div>
                );
              },
            )}
          </div>
        </article>

        <article className="rounded-[22px] border border-black/10 bg-[#DC2727] p-6 text-white md:p-8 xl:col-span-4">
          <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-white/50">
            Menu opportunity
          </p>

          <p className="mt-8 text-[72px] font-black leading-none tracking-[-0.07em]">
            <CountUp value={menuOpportunity} />
          </p>

          <h2 className="mt-5 text-[25px] font-black leading-tight tracking-[-0.04em]">
            επισκέψεις χωρίς άνοιγμα μενού.
          </h2>

          <p className="mt-5 text-[12px] leading-relaxed text-white/55">
            Η μέτρηση αφορά τις τελευταίες
            7 ημέρες και δείχνει πόσες
            επισκέψεις δεν προχώρησαν στο
            ψηφιακό μενού.
          </p>

          <div className="mt-10 h-2 overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full rounded-full bg-white"
              style={{
                width: `${Math.min(
                  sevenDayConversion,
                  100,
                )}%`,
              }}
            />
          </div>

          <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.16em] text-white/50">
            <CountUp value={sevenDayConversion} fractionDigits={1} />
            % άνοιξαν το μενού
          </p>
        </article>
      </section>

      <section className="rounded-[22px] border border-black/10 bg-white p-6 md:p-8">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
              Live activity
            </p>

            <h2 className="mt-3 text-[28px] font-black tracking-[-0.04em]">
              Πρόσφατα ανοίγματα μενού
            </h2>
          </div>

          <span className="flex items-center gap-2 text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/35">
            <span className="h-2 w-2 animate-pulse rounded-full bg-[#DC2727]" />
            Live
          </span>
        </div>

        <div className="mt-8">
          {menuEvents.length === 0 ? (
            <div className="rounded-[16px] bg-[#F6F6F4] px-6 py-12 text-center">
              <p className="text-[32px]">
                ☰
              </p>

              <p className="mt-4 text-[14px] font-bold">
                Δεν υπάρχει ακόμη άνοιγμα
                μενού.
              </p>

              <p className="mx-auto mt-2 max-w-md text-[12px] leading-relaxed text-[#222]/40">
                Μόλις κάποιος επισκέπτης
                πατήσει το κουμπί του
                μενού, η ενέργεια θα
                εμφανιστεί εδώ αυτόματα.
              </p>
            </div>
          ) : (
            menuEvents.map(
              (event, index) => (
                <div
                  key={`${event.created_at}-${index}`}
                  className={`grid grid-cols-[70px_1fr_auto] items-center gap-4 py-4 ${
                    index !== 0
                      ? "border-t border-black/8"
                      : ""
                  }`}
                >
                  <span className="font-mono text-[11px] font-bold text-[#222]/35">
                    {new Intl.DateTimeFormat(
                      "el-GR",
                      {
                        hour: "2-digit",
                        minute:
                          "2-digit",
                        hour12: false,
                        timeZone:
                          "Europe/Athens",
                      },
                    ).format(
                      new Date(
                        event.created_at,
                      ),
                    )}
                  </span>

                  <div>
                    <p className="text-[13px] font-bold">
                      Άνοιγμα ψηφιακού μενού
                    </p>

                    <p className="mt-1 text-[10px] text-[#222]/35">
                      {typeof event.metadata
                        ?.destination ===
                      "string"
                        ? event.metadata
                            .destination
                        : "Σελίδα μενού"}
                    </p>
                  </div>

                  <span className="rounded-full bg-[#222]/5 px-3 py-1.5 text-[9px] font-bold uppercase tracking-[0.12em] text-[#222]/50">
                    {formatSource(
                      event.source,
                    )}
                  </span>
                </div>
              ),
            )
          )}
        </div>
      </section>
    </div>
  );
}

function SettingsTab({
  analytics,
  userEmail,
  onLogout,
  onAnalyticsChange,
  onSubscriptionBlocked,
}: {
  analytics: AnalyticsResponse;
  userEmail: string;
  onLogout: () => Promise<void>;
  onAnalyticsChange: (
    analytics: AnalyticsResponse,
  ) => void;
  onSubscriptionBlocked: (
    reason: "cancelled" | "payment",
  ) => void;
}) {
  const [
    centerTab,
    setCenterTab,
  ] = useState<
    "profile" | "account" | "subscription"
  >(() => {
    if (typeof window === "undefined") {
      return "profile";
    }

    const rawHash =
      window.location.hash.replace(/^#/, "");
    const [, search = ""] =
      rawHash.split("?");

    return new URLSearchParams(
      search,
    ).get("settings") ===
      "subscription"
      ? "subscription"
      : "profile";
  });

  const [newPassword, setNewPassword] =
    useState("");
  const [
    confirmPassword,
    setConfirmPassword,
  ] = useState("");
  const [showPassword, setShowPassword] =
    useState(false);
  const [
    savingPassword,
    setSavingPassword,
  ] = useState(false);
  const [passwordError, setPasswordError] =
    useState("");
  const [
    passwordSuccess,
    setPasswordSuccess,
  ] = useState("");

  const [
    uploadingAvatar,
    setUploadingAvatar,
  ] = useState(false);
  const [
    avatarError,
    setAvatarError,
  ] = useState("");

  const [
    avatarCrop,
    setAvatarCrop,
  ] = useState<{
    file: File;
    url: string;
    width: number;
    height: number;
  } | null>(null);
  const [avatarZoom, setAvatarZoom] =
    useState(1);
  const [
    avatarOffset,
    setAvatarOffset,
  ] = useState({ x: 0, y: 0 });
  const avatarDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const AVATAR_CROP_SIZE = 300;

  useEffect(() => {
    return () => {
      if (avatarCrop?.url) {
        URL.revokeObjectURL(
          avatarCrop.url,
        );
      }
    };
  }, [avatarCrop?.url]);

  const [
    managingSubscription,
    setManagingSubscription,
  ] = useState(false);
  const [
    openingBillingPortal,
    setOpeningBillingPortal,
  ] = useState(false);
  const [
    subscriptionError,
    setSubscriptionError,
  ] = useState("");
  const [
    invoicePreviewHtml,
    setInvoicePreviewHtml,
  ] = useState<string | null>(null);

  const [
    billingDocuments,
    setBillingDocuments,
  ] = useState<
    Array<{
      id: string;
      document_type: string;
      status: string;
      source: string;
      currency: string;
      subtotal_cents: number;
      vat_cents: number;
      total_cents: number;
      document_number:
        | string
        | null;
      stripe_invoice_id:
        | string
        | null;
      provider_name:
        | string
        | null;
      provider_document_id:
        | string
        | null;
      provider_mark:
        | string
        | null;
      provider_uid:
        | string
        | null;
      hosted_url:
        | string
        | null;
      pdf_url:
        | string
        | null;
      issued_at:
        | string
        | null;
      due_at:
        | string
        | null;
      paid_at:
        | string
        | null;
      period_start:
        | string
        | null;
      period_end:
        | string
        | null;
      created_at: string;
    }>
  >([]);
  const [
    loadingBillingHistory,
    setLoadingBillingHistory,
  ] = useState(false);
  const [
    billingHistoryError,
    setBillingHistoryError,
  ] = useState("");


  const [
    billingIssuerProfile,
    setBillingIssuerProfile,
  ] = useState({
    legal_name: "",
    trade_name: "Zisto",
    tax_id: "",
    tax_country: "GR",
    tax_office: "",
    activity: "",
    address_line1: "",
    address_line2: "",
    city: "",
    region: "",
    postal_code: "",
    country_code: "GR",
    invoice_provider:
      "unconfigured",
    provider_account_id: "",
    live_billing_enabled:
      false,
  });

  const [
    billingProfile,
    setBillingProfile,
  ] = useState({
    customer_type: "business",
    legal_name: "",
    trade_name: "",
    tax_id: "",
    tax_country: "GR",
    tax_office: "",
    activity: "",
    invoice_email:
      userEmail ?? "",
    address_line1: "",
    address_line2: "",
    city: "",
    region: "",
    postal_code: "",
    country_code: "GR",
  });
  const [
    loadingBillingProfile,
    setLoadingBillingProfile,
  ] = useState(false);
  const [
    savingBillingProfile,
    setSavingBillingProfile,
  ] = useState(false);
  const [
    editingBillingProfile,
    setEditingBillingProfile,
  ] = useState(false);
  const [
    billingProfileError,
    setBillingProfileError,
  ] = useState("");
  const [
    billingProfileSuccess,
    setBillingProfileSuccess,
  ] = useState("");



  const roleLabels: Record<string, string> = {
    owner: "Ιδιοκτήτης",
    manager: "Διαχειριστής",
    staff: "Προσωπικό",
  };

  const membershipRole =
    analytics.membership_role ?? "staff";

  const subscription =
    analytics.subscription;

  useEffect(() => {
    if (
      centerTab !== "subscription" ||
      membershipRole !== "owner"
    ) {
      return;
    }

    let cancelled = false;

    async function loadBillingHistory() {
      setBillingHistoryError("");

      try {
        setLoadingBillingHistory(
          true,
        );

        const {
          data: { session },
        } =
          await supabase.auth.getSession();

        if (!session) {
          window.location.hash =
            "/login";
          return;
        }

        const response =
          await fetch(
            `/api/analytics?business_id=${encodeURIComponent(
              analytics.business_id,
            )}&view=billing-history`,
            {
              headers: {
                Authorization:
                  `Bearer ${session.access_token}`,
              },
              cache: "no-store",
            },
          );

        const result =
          await response.json();

        if (!response.ok) {
          throw new Error(
            result.error ||
              "Δεν ήταν δυνατή η φόρτωση του ιστορικού πληρωμών.",
          );
        }

        if (!cancelled) {
          setBillingDocuments(
            Array.isArray(
              result.documents,
            )
              ? result.documents
              : [],
          );

          if (
            result.billing_profile
          ) {
            const profile =
              result.billing_profile;

            setBillingProfile(
              (current) => ({
                ...current,
                customer_type:
                  profile.customer_type ??
                  current.customer_type,
                legal_name:
                  profile.legal_name ??
                  "",
                trade_name:
                  profile.trade_name ??
                  "",
                tax_id:
                  profile.tax_id ?? "",
                tax_country:
                  profile.tax_country ??
                  "GR",
                tax_office:
                  profile.tax_office ??
                  "",
                activity:
                  profile.activity ??
                  "",
                invoice_email:
                  profile.invoice_email ??
                  "",
                address_line1:
                  profile.address_line1 ??
                  "",
                address_line2:
                  profile.address_line2 ??
                  "",
                city:
                  profile.city ?? "",
                region:
                  profile.region ?? "",
                postal_code:
                  profile.postal_code ??
                  "",
                country_code:
                  profile.country_code ??
                  "GR",
              }),
            );
          }

          if (
            result.issuer_profile
          ) {
            const issuer =
              result.issuer_profile;

            setBillingIssuerProfile(
              (current) => ({
                ...current,
                legal_name:
                  issuer.legal_name ??
                  "",
                trade_name:
                  issuer.trade_name ??
                  "Zisto",
                tax_id:
                  issuer.tax_id ?? "",
                tax_country:
                  issuer.tax_country ??
                  "GR",
                tax_office:
                  issuer.tax_office ??
                  "",
                activity:
                  issuer.activity ?? "",
                address_line1:
                  issuer.address_line1 ??
                  "",
                address_line2:
                  issuer.address_line2 ??
                  "",
                city:
                  issuer.city ?? "",
                region:
                  issuer.region ?? "",
                postal_code:
                  issuer.postal_code ??
                  "",
                country_code:
                  issuer.country_code ??
                  "GR",
                invoice_provider:
                  issuer.invoice_provider ??
                  "unconfigured",
                provider_account_id:
                  issuer.provider_account_id ??
                  "",
                live_billing_enabled:
                  Boolean(
                    issuer.live_billing_enabled,
                  ),
              }),
            );
          }
        }
      } catch (error) {
        if (!cancelled) {
          setBillingHistoryError(
            error instanceof Error
              ? error.message
              : "Δεν ήταν δυνατή η φόρτωση του ιστορικού πληρωμών.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingBillingHistory(
            false,
          );
        }
      }
    }

    void loadBillingHistory();

    return () => {
      cancelled = true;
    };
  }, [
    centerTab,
    analytics.business_id,
    membershipRole,
  ]);


  useEffect(() => {
    if (
      centerTab !== "account" ||
      membershipRole !== "owner"
    ) {
      return;
    }

    let cancelled = false;

    async function loadBillingProfile() {
      setBillingProfileError("");
      setBillingProfileSuccess("");

      try {
        setLoadingBillingProfile(
          true,
        );

        const {
          data: { session },
        } =
          await supabase.auth.getSession();

        if (!session) {
          window.location.hash =
            "/login";
          return;
        }

        const response =
          await fetch(
            `/api/analytics?business_id=${encodeURIComponent(
              analytics.business_id,
            )}&view=billing-profile`,
            {
              headers: {
                Authorization:
                  `Bearer ${session.access_token}`,
              },
            },
          );

        const result =
          await response.json();

        if (!response.ok) {
          throw new Error(
            result.error ||
              "Δεν ήταν δυνατή η φόρτωση των στοιχείων τιμολόγησης.",
          );
        }

        if (
          !cancelled &&
          result.billing_profile
        ) {
          const profile =
            result.billing_profile;

          setBillingProfile({
            customer_type:
              profile.customer_type ??
              "business",
            legal_name:
              profile.legal_name ??
              "",
            trade_name:
              profile.trade_name ??
              "",
            tax_id:
              profile.tax_id ?? "",
            tax_country:
              profile.tax_country ??
              "GR",
            tax_office:
              profile.tax_office ??
              "",
            activity:
              profile.activity ??
              "",
            invoice_email:
              profile.invoice_email ??
              userEmail ??
              "",
            address_line1:
              profile.address_line1 ??
              "",
            address_line2:
              profile.address_line2 ??
              "",
            city:
              profile.city ?? "",
            region:
              profile.region ?? "",
            postal_code:
              profile.postal_code ??
              "",
            country_code:
              profile.country_code ??
              "GR",
          });
        }
      } catch (error) {
        if (!cancelled) {
          setBillingProfileError(
            error instanceof Error
              ? error.message
              : "Δεν ήταν δυνατή η φόρτωση των στοιχείων τιμολόγησης.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingBillingProfile(
            false,
          );
        }
      }
    }

    void loadBillingProfile();

    return () => {
      cancelled = true;
    };
  }, [
    centerTab,
    analytics.business_id,
    membershipRole,
    userEmail,
  ]);

  async function saveBillingProfile(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    setBillingProfileError("");
    setBillingProfileSuccess("");

    try {
      setSavingBillingProfile(
        true,
      );

      const {
        data: { session },
      } =
        await supabase.auth.getSession();

      if (!session) {
        window.location.hash =
          "/login";
        return;
      }

      const response =
        await fetch(
          `/api/analytics?business_id=${encodeURIComponent(
            analytics.business_id,
          )}&view=billing-profile`,
          {
            method: "PATCH",
            headers: {
              "Content-Type":
                "application/json",
              Authorization:
                `Bearer ${session.access_token}`,
            },
            body: JSON.stringify(
              billingProfile,
            ),
          },
        );

      const result =
        await response.json();

      if (!response.ok) {
        throw new Error(
          result.error ||
            "Δεν ήταν δυνατή η αποθήκευση.",
        );
      }

      if (result.billing_profile) {
        const profile =
          result.billing_profile;

        setBillingProfile(
          (current) => ({
            ...current,
            customer_type:
              profile.customer_type ??
              current.customer_type,
            legal_name:
              profile.legal_name ??
              "",
            trade_name:
              profile.trade_name ??
              "",
            tax_id:
              profile.tax_id ?? "",
            tax_country:
              profile.tax_country ??
              "GR",
            tax_office:
              profile.tax_office ??
              "",
            activity:
              profile.activity ??
              "",
            invoice_email:
              profile.invoice_email ??
              "",
            address_line1:
              profile.address_line1 ??
              "",
            address_line2:
              profile.address_line2 ??
              "",
            city:
              profile.city ?? "",
            region:
              profile.region ?? "",
            postal_code:
              profile.postal_code ??
              "",
            country_code:
              profile.country_code ??
              "GR",
          }),
        );
      }

      setBillingProfileSuccess(
        "Τα στοιχεία τιμολόγησης αποθηκεύτηκαν.",
      );
      setEditingBillingProfile(false);
    } catch (error) {
      setBillingProfileError(
        error instanceof Error
          ? error.message
          : "Δεν ήταν δυνατή η αποθήκευση.",
      );
    } finally {
      setSavingBillingProfile(
        false,
      );
    }
  }



  function formatMoney(
    cents: number,
    currency = "EUR",
  ) {
    return new Intl.NumberFormat("el-GR", {
      style: "currency",
      currency,
    }).format(cents / 100);
  }

  function formatDate(
    value: string | null,
  ) {
    if (!value) {
      return "—";
    }

    return new Intl.DateTimeFormat("el-GR", {
      dateStyle: "long",
    }).format(new Date(value));
  }

  function escapeInvoiceHtml(
    value:
      | string
      | number
      | null
      | undefined,
  ) {
    return String(
      value ?? "",
    )
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function openZistoInvoice(
    document: {
      id: string;
      status: string;
      currency: string;
      subtotal_cents: number;
      vat_cents: number;
      total_cents: number;
      document_number:
        | string
        | null;
      provider_mark:
        | string
        | null;
      provider_uid:
        | string
        | null;
      provider_name?:
        | string
        | null;
      provider_document_id?:
        | string
        | null;
      metadata?: {
        provider_qr_url?: string | null;
        provider_qr_image_url?: string | null;
        provider_auth_string?: string | null;
        provider_software_license?: string | null;
        provider_website?: string | null;
        [key: string]: unknown;
      } | null;
      issued_at:
        | string
        | null;
      paid_at:
        | string
        | null;
      period_start:
        | string
        | null;
      period_end:
        | string
        | null;
      created_at: string;
      pdf_url:
        | string
        | null;
    },
  ) {
    const providerQrUrl =
      (document.metadata
        ?.provider_qr_image_url as
        | string
        | null
        | undefined) ||
      (document.metadata
        ?.provider_qr_url as
        | string
        | null
        | undefined) ||
      "";

    const providerAuthString =
      (document.metadata
        ?.provider_auth_string as
        | string
        | null
        | undefined) ||
      "";

    const providerSoftwareLicense =
      (document.metadata
        ?.provider_software_license as
        | string
        | null
        | undefined) ||
      "";

    const providerWebsite =
      (document.metadata
        ?.provider_website as
        | string
        | null
        | undefined) ||
      "";

    const isFiscalDocument =
      billingIssuerProfile
        .live_billing_enabled &&
      billingIssuerProfile
        .invoice_provider !==
        "unconfigured" &&
      Boolean(
        document.provider_mark &&
          document.provider_document_id &&
          providerQrUrl &&
          providerAuthString,
      );

    const issuerName =
      billingIssuerProfile
        .legal_name ||
      billingIssuerProfile
        .trade_name ||
      "Zisto";

    const customerName =
      billingProfile.legal_name ||
      billingProfile.trade_name ||
      analytics.business.name;

    const customerAddress = [
      billingProfile.address_line1,
      billingProfile.address_line2,
      billingProfile.city,
      billingProfile.region,
      billingProfile.postal_code,
      billingProfile.country_code,
    ]
      .filter(Boolean)
      .join(", ");

    const issuerAddress = [
      billingIssuerProfile
        .address_line1,
      billingIssuerProfile
        .address_line2,
      billingIssuerProfile.city,
      billingIssuerProfile.region,
      billingIssuerProfile
        .postal_code,
      billingIssuerProfile
        .country_code,
    ]
      .filter(Boolean)
      .join(", ");

    const vatRate =
      subscription?.vat_rate ??
      0;

    const statusLabel =
      document.status === "paid"
        ? "ΠΛΗΡΩΘΗΚΕ"
        : document.status === "open"
          ? "ΕΚΚΡΕΜΕΙ"
          : document.status.toUpperCase();

    const warningHtml =
      isFiscalDocument
        ? ""
        : `
          <div class="warning">
            ΠΡΟΕΠΙΣΚΟΠΗΣΗ — ΔΕΝ ΑΠΟΤΕΛΕΙ ΦΟΡΟΛΟΓΙΚΟ ΠΑΡΑΣΤΑΤΙΚΟ
          </div>
        `;

    const issuedAtValue =
      document.issued_at ??
      document.created_at;

    const issuedTime =
      new Intl.DateTimeFormat(
        "el-GR",
        {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        },
      ).format(
        new Date(issuedAtValue),
      );

    const fiscalHtml =
      isFiscalDocument
        ? `
          <section class="provider-proof">
            <div class="provider-proof-copy">
              <div class="eyebrow">Στοιχεία ηλεκτρονικής έκδοσης</div>
              <div class="proof-grid">
                <div><span>MARK</span><strong>${escapeInvoiceHtml(
                  document.provider_mark,
                )}</strong></div>
                <div><span>Αναγνωριστικό</span><strong>${escapeInvoiceHtml(
                  document.provider_document_id,
                )}</strong></div>
                <div><span>UID</span><strong>${escapeInvoiceHtml(
                  document.provider_uid || "—",
                )}</strong></div>
                <div><span>Ώρα έκδοσης</span><strong>${escapeInvoiceHtml(
                  issuedTime,
                )}</strong></div>
                <div><span>Πάροχος</span><strong>${escapeInvoiceHtml(
                  document.provider_name ||
                    billingIssuerProfile.invoice_provider,
                )}</strong></div>
                <div><span>Άδεια λογισμικού ΥΠΑΗΕΣ</span><strong>${escapeInvoiceHtml(
                  providerSoftwareLicense || "—",
                )}</strong></div>
              </div>
              <div class="auth-string">
                <span>Συμβολοσειρά αυθεντικοποίησης</span>
                <code>${escapeInvoiceHtml(
                  providerAuthString,
                )}</code>
              </div>
              ${
                providerWebsite
                  ? `<a class="provider-site" href="${escapeInvoiceHtml(
                      providerWebsite,
                    )}" target="_blank" rel="noreferrer">Website παρόχου</a>`
                  : ""
              }
            </div>
            <div class="provider-qr">
              <img
                src="${escapeInvoiceHtml(
                  providerQrUrl,
                )}"
                alt="QR επαλήθευσης ηλεκτρονικού τιμολογίου"
              />
              <span>Σάρωση για επαλήθευση</span>
            </div>
          </section>
        `
        : "";
    
    const stripeReference =
      document.pdf_url
        ? `
          <a class="stripe-link" href="${escapeInvoiceHtml(
            document.pdf_url,
          )}" target="_blank" rel="noreferrer">
            Stripe payment document
          </a>
        `
        : "";

    const html = `
<!doctype html>
<html lang="el">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeInvoiceHtml(
      document.document_number ??
        "Zisto Invoice",
    )}</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: #efefed;
    color: #222;
    font-family: Arial, Helvetica, sans-serif;
  }
  .toolbar {
    position: sticky;
    top: 0;
    z-index: 10;
    display: flex;
    justify-content: center;
    gap: 10px;
    padding: 14px;
    background: rgba(239,239,237,.96);
    border-bottom: 1px solid rgba(0,0,0,.08);
  }
  .toolbar button {
    border: 0;
    border-radius: 999px;
    padding: 12px 20px;
    background: #222;
    color: white;
    font-weight: 800;
    cursor: pointer;
  }
  .sheet {
    width: 210mm;
    min-height: 297mm;
    margin: 24px auto;
    background: white;
    padding: 18mm 17mm;
    box-shadow: 0 24px 80px rgba(0,0,0,.12);
  }
  .top {
    display: flex;
    justify-content: space-between;
    gap: 30px;
    align-items: flex-start;
  }
  .logo {
    display: flex;
    align-items: center;
  }
  .logo-image {
    display: block;
    height: 30px;
    width: auto;
  }
  .doc-meta { text-align: right; }
  .eyebrow {
    font-size: 9px;
    letter-spacing: .18em;
    font-weight: 800;
    color: #DC2727;
    text-transform: uppercase;
  }
  h1 {
    margin: 8px 0 0;
    font-size: 28px;
    letter-spacing: -1px;
  }
  .doc-number {
    margin-top: 8px;
    color: #777;
    font-size: 12px;
  }
  .doc-detail {
    margin-top: 7px;
    display: flex;
    justify-content: flex-end;
    gap: 12px;
    color: #777;
    font-size: 9px;
  }
  .provider-proof {
    margin-top: 14mm;
    padding: 14px;
    display: grid;
    grid-template-columns: 1fr 112px;
    gap: 16px;
    border: 1px solid #ddd;
    border-radius: 12px;
  }
  .proof-grid {
    margin-top: 10px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 9px 18px;
  }
  .proof-grid div {
    min-width: 0;
  }
  .proof-grid span,
  .auth-string span {
    display: block;
    margin-bottom: 3px;
    color: #888;
    font-size: 8px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: .08em;
  }
  .proof-grid strong {
    display: block;
    overflow-wrap: anywhere;
    font-size: 9px;
  }
  .auth-string {
    margin-top: 12px;
  }
  .auth-string code {
    display: block;
    overflow-wrap: anywhere;
    font-size: 8px;
    line-height: 1.45;
  }
  .provider-site {
    display: inline-block;
    margin-top: 10px;
    color: #555;
    font-size: 9px;
    text-decoration: underline;
  }
  .provider-qr {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 7px;
  }
  .provider-qr img {
    width: 96px;
    height: 96px;
    object-fit: contain;
  }
  .provider-qr span {
    color: #777;
    font-size: 8px;
    text-align: center;
  }
  .warning {
    margin-top: 24px;
    padding: 12px 14px;
    border-radius: 10px;
    background: #fff3f3;
    color: #c52525;
    font-size: 10px;
    font-weight: 900;
    letter-spacing: .08em;
    text-align: center;
  }
  .party-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14mm;
    margin-top: 18mm;
  }
  .party {
    border-top: 1px solid #ddd;
    padding-top: 12px;
  }
  .party h2 {
    margin: 8px 0 10px;
    font-size: 15px;
  }
  .line {
    margin: 5px 0;
    font-size: 11px;
    line-height: 1.45;
    color: #555;
  }
  .line strong { color: #222; }
  table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 18mm;
  }
  th {
    padding: 10px 8px;
    border-bottom: 1px solid #222;
    font-size: 9px;
    letter-spacing: .12em;
    text-transform: uppercase;
    text-align: left;
  }
  td {
    padding: 15px 8px;
    border-bottom: 1px solid #eee;
    font-size: 11px;
    vertical-align: top;
  }
  .right { text-align: right; }
  .summary {
    width: 48%;
    margin-left: auto;
    margin-top: 14mm;
  }
  .summary-row {
    display: flex;
    justify-content: space-between;
    gap: 20px;
    padding: 8px 0;
    font-size: 11px;
  }
  .summary-row.total {
    margin-top: 5px;
    padding-top: 12px;
    border-top: 2px solid #222;
    font-size: 18px;
    font-weight: 900;
  }
  .status {
    margin-top: 14mm;
    display: inline-block;
    border-radius: 999px;
    padding: 8px 12px;
    background: #dff7e8;
    color: #13763a;
    font-size: 9px;
    font-weight: 900;
    letter-spacing: .1em;
  }
  .footer {
    margin-top: 22mm;
    padding-top: 10px;
    border-top: 1px solid #ddd;
    display: flex;
    justify-content: space-between;
    gap: 20px;
    color: #999;
    font-size: 9px;
  }
  .stripe-link {
    color: #777;
    text-decoration: underline;
  }
  @media print {
    body { background: white; }
    .toolbar { display: none; }
    .sheet {
      margin: 0;
      box-shadow: none;
      width: 210mm;
      min-height: 297mm;
    }
    @page {
      size: A4;
      margin: 0;
    }
  }
</style>
</head>
<body>
  <div class="toolbar">
    <button onclick="window.print()">Εκτύπωση / Αποθήκευση PDF</button>
  </div>
  <main class="sheet">
    <div class="top">
      <div class="logo">
        <img
          src="${escapeInvoiceHtml(
            new URL(
              WORDMARK,
              window.location.origin,
            ).toString(),
          )}"
          alt="Zisto"
          class="logo-image"
        />
      </div>
      <div class="doc-meta">
        <div class="eyebrow">Χρεώσεις Zisto</div>
        <h1>${
          isFiscalDocument
            ? "Τιμολόγιο Παροχής Υπηρεσιών"
            : "Προεπισκόπηση τιμολογίου"
        }</h1>
        <div class="doc-number">
          Αρ. παραστατικού: ${escapeInvoiceHtml(
            document.document_number ??
              "Χωρίς αριθμό",
          )}
        </div>
        <div class="doc-detail">
          <span>Ημερομηνία έκδοσης: <b>${escapeInvoiceHtml(
            formatDate(issuedAtValue),
          )}</b></span>
          <span>Ώρα: <b>${escapeInvoiceHtml(
            issuedTime,
          )}</b></span>
        </div>
      </div>
    </div>

    ${warningHtml}

    <section class="party-grid">
      <div class="party">
        <div class="eyebrow">Εκδότης</div>
        <h2>${escapeInvoiceHtml(
          issuerName,
        )}</h2>
        <div class="line"><strong>ΑΦΜ:</strong> ${escapeInvoiceHtml(
          billingIssuerProfile
            .tax_id ||
            "Δεν έχει οριστεί",
        )}</div>
        <div class="line"><strong>ΔΟΥ:</strong> ${escapeInvoiceHtml(
          billingIssuerProfile
            .tax_office ||
            "Δεν έχει οριστεί",
        )}</div>
        <div class="line">${escapeInvoiceHtml(
          billingIssuerProfile
            .activity,
        )}</div>
        <div class="line">${escapeInvoiceHtml(
          issuerAddress ||
            "Στοιχεία εκδότη θα συμπληρωθούν με την έναρξη της εταιρείας.",
        )}</div>
      </div>

      <div class="party">
        <div class="eyebrow">Πελάτης</div>
        <h2>${escapeInvoiceHtml(
          customerName,
        )}</h2>
        <div class="line"><strong>ΑΦΜ:</strong> ${escapeInvoiceHtml(
          billingProfile.tax_id ||
            "—",
        )}</div>
        <div class="line"><strong>ΔΟΥ:</strong> ${escapeInvoiceHtml(
          billingProfile
            .tax_office || "—",
        )}</div>
        <div class="line">${escapeInvoiceHtml(
          billingProfile.activity,
        )}</div>
        <div class="line">${escapeInvoiceHtml(
          customerAddress,
        )}</div>
        <div class="line">${escapeInvoiceHtml(
          billingProfile
            .invoice_email,
        )}</div>
      </div>
    </section>

    <table>
      <thead>
        <tr>
          <th>Περιγραφή υπηρεσίας</th>
          <th>Περίοδος παροχής</th>
          <th class="right">Ποσ.</th>
          <th class="right">Τιμή μονάδας</th>
          <th class="right">ΦΠΑ</th>
          <th class="right">Καθαρή αξία</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            Συνδρομητική υπηρεσία Zisto — ${escapeInvoiceHtml(
              analytics.business.name,
            )}
          </td>
          <td>
            ${escapeInvoiceHtml(
              document.period_start
                ? formatDate(
                    document.period_start,
                  )
                : "—",
            )}
            —
            ${escapeInvoiceHtml(
              document.period_end
                ? formatDate(
                    document.period_end,
                  )
                : "—",
            )}
          </td>
          <td class="right">1</td>
          <td class="right">
            ${escapeInvoiceHtml(
              formatMoney(
                document.subtotal_cents,
                document.currency,
              ),
            )}
          </td>
          <td class="right">${escapeInvoiceHtml(
            vatRate,
          )}%</td>
          <td class="right">
            ${escapeInvoiceHtml(
              formatMoney(
                document.subtotal_cents,
                document.currency,
              ),
            )}
          </td>
        </tr>
      </tbody>
    </table>

    <section class="summary">
      <div class="summary-row">
        <span>Καθαρή αξία</span>
        <strong>${escapeInvoiceHtml(
          formatMoney(
            document.subtotal_cents,
            document.currency,
          ),
        )}</strong>
      </div>
      <div class="summary-row">
        <span>ΦΠΑ ${escapeInvoiceHtml(
          vatRate,
        )}%</span>
        <strong>${escapeInvoiceHtml(
          formatMoney(
            document.vat_cents,
            document.currency,
          ),
        )}</strong>
      </div>
      <div class="summary-row total">
        <span>Σύνολο</span>
        <span>${escapeInvoiceHtml(
          formatMoney(
            document.total_cents,
            document.currency,
          ),
        )}</span>
      </div>
    </section>

    <div class="status">${escapeInvoiceHtml(
      statusLabel,
    )}</div>

    ${fiscalHtml}

    <footer class="footer">
      <span>
        Έκδοση: ${escapeInvoiceHtml(
          formatDate(
            document.issued_at ??
              document.created_at,
          ),
        )}
      </span>
      <span>
        ${
          document.paid_at
            ? `Πληρωμή: ${escapeInvoiceHtml(
                formatDate(
                  document.paid_at,
                ),
              )}`
            : ""
        }
      </span>
      ${stripeReference}
    </footer>
  </main>
</body>
</html>`;

    setInvoicePreviewHtml(
      html,
    );
  }

  function intervalLabel(months: number) {
    if (months === 1) return "Κάθε μήνα";
    if (months === 3)
      return "Κάθε 3 μήνες";
    if (months === 6)
      return "Κάθε 6 μήνες";
    if (months === 12)
      return "Κάθε χρόνο";
    return `Κάθε ${months} μήνες`;
  }

  function subscriptionAgeText(
    startsAt: string,
  ) {
    const startDate =
      new Date(startsAt);
    const now = new Date();

    const months =
      Math.max(
        0,
        (now.getFullYear() -
          startDate.getFullYear()) *
          12 +
          now.getMonth() -
          startDate.getMonth(),
      );

    if (months === 0) {
      return "Λιγότερο από 1 μήνα";
    }

    if (months === 1) {
      return "1 μήνα";
    }

    if (months < 12) {
      return `${months} μήνες`;
    }

    const years =
      Math.floor(months / 12);
    const remainingMonths =
      months % 12;

    return remainingMonths
      ? `${years} έτ. και ${remainingMonths} μ.`
      : `${years} έτη`;
  }

  async function handlePasswordUpdate(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    setPasswordError("");
    setPasswordSuccess("");

    if (newPassword.length < 8) {
      setPasswordError(
        "Ο νέος κωδικός πρέπει να περιέχει τουλάχιστον 8 χαρακτήρες.",
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError(
        "Οι δύο κωδικοί δεν ταιριάζουν.",
      );
      return;
    }

    try {
      setSavingPassword(true);

      const { error } =
        await supabase.auth.updateUser({
          password: newPassword,
        });

      if (error) {
        throw error;
      }

      setNewPassword("");
      setConfirmPassword("");
      setPasswordSuccess(
        "Ο κωδικός ενημερώθηκε επιτυχώς.",
      );
    } catch (error) {
      setPasswordError(
        error instanceof Error
          ? error.message
          : "Δεν ήταν δυνατή η αλλαγή του κωδικού.",
      );
    } finally {
      setSavingPassword(false);
    }
  }

  function closeAvatarCrop() {
    setAvatarCrop(null);
    setAvatarZoom(1);
    setAvatarOffset({ x: 0, y: 0 });
    avatarDragRef.current = null;
  }

  function getAvatarCropMetrics(
    zoom = avatarZoom,
  ) {
    if (!avatarCrop) {
      return null;
    }

    const baseScale = Math.max(
      AVATAR_CROP_SIZE /
        avatarCrop.width,
      AVATAR_CROP_SIZE /
        avatarCrop.height,
    );

    const scale = baseScale * zoom;
    const displayWidth =
      avatarCrop.width * scale;
    const displayHeight =
      avatarCrop.height * scale;

    return {
      scale,
      displayWidth,
      displayHeight,
      maxX: Math.max(
        0,
        (displayWidth -
          AVATAR_CROP_SIZE) /
          2,
      ),
      maxY: Math.max(
        0,
        (displayHeight -
          AVATAR_CROP_SIZE) /
          2,
      ),
    };
  }

  function clampAvatarOffset(
    x: number,
    y: number,
    zoom = avatarZoom,
  ) {
    const metrics =
      getAvatarCropMetrics(zoom);

    if (!metrics) {
      return { x: 0, y: 0 };
    }

    return {
      x: Math.max(
        -metrics.maxX,
        Math.min(metrics.maxX, x),
      ),
      y: Math.max(
        -metrics.maxY,
        Math.min(metrics.maxY, y),
      ),
    };
  }

  function handleAvatarSelect(
    event: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file =
      event.target.files?.[0];

    event.target.value = "";

    if (!file) {
      return;
    }

    setAvatarError("");

    if (
      ![
        "image/jpeg",
        "image/png",
        "image/webp",
      ].includes(file.type)
    ) {
      setAvatarError(
        "Χρησιμοποίησε JPG, PNG ή WebP.",
      );
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setAvatarError(
        "Η εικόνα πρέπει να είναι έως 5MB.",
      );
      return;
    }

    const objectUrl =
      URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      setAvatarZoom(1);
      setAvatarOffset({
        x: 0,
        y: 0,
      });
      setAvatarCrop({
        file,
        url: objectUrl,
        width:
          image.naturalWidth,
        height:
          image.naturalHeight,
      });
    };

    image.onerror = () => {
      URL.revokeObjectURL(
        objectUrl,
      );
      setAvatarError(
        "Δεν ήταν δυνατή η ανάγνωση της εικόνας.",
      );
    };

    image.src = objectUrl;
  }

  function handleAvatarPointerDown(
    event: React.PointerEvent<HTMLDivElement>,
  ) {
    if (!avatarCrop) {
      return;
    }

    event.currentTarget.setPointerCapture(
      event.pointerId,
    );

    avatarDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX:
        avatarOffset.x,
      offsetY:
        avatarOffset.y,
    };
  }

  function handleAvatarPointerMove(
    event: React.PointerEvent<HTMLDivElement>,
  ) {
    const drag =
      avatarDragRef.current;

    if (
      !drag ||
      drag.pointerId !==
        event.pointerId
    ) {
      return;
    }

    const next =
      clampAvatarOffset(
        drag.offsetX +
          event.clientX -
          drag.startX,
        drag.offsetY +
          event.clientY -
          drag.startY,
      );

    setAvatarOffset(next);
  }

  function handleAvatarPointerEnd(
    event: React.PointerEvent<HTMLDivElement>,
  ) {
    if (
      avatarDragRef.current
        ?.pointerId ===
      event.pointerId
    ) {
      avatarDragRef.current =
        null;
    }
  }

  function handleAvatarZoom(
    nextZoom: number,
  ) {
    const next = Math.max(
      1,
      Math.min(3, nextZoom),
    );

    setAvatarZoom(next);
    setAvatarOffset((current) =>
      clampAvatarOffset(
        current.x,
        current.y,
        next,
      ),
    );
  }

  async function createCroppedAvatarBlob() {
    if (!avatarCrop) {
      throw new Error(
        "Δεν έχει επιλεγεί εικόνα.",
      );
    }

    const image = new Image();
    image.src = avatarCrop.url;

    if ("decode" in image) {
      await image.decode();
    } else {
      await new Promise<void>(
        (resolve, reject) => {
          image.onload = () =>
            resolve();
          image.onerror = () =>
            reject(
              new Error(
                "Δεν ήταν δυνατή η ανάγνωση της εικόνας.",
              ),
            );
        },
      );
    }

    const metrics =
      getAvatarCropMetrics();

    if (!metrics) {
      throw new Error(
        "Δεν ήταν δυνατή η δημιουργία crop.",
      );
    }

    const imageLeft =
      AVATAR_CROP_SIZE / 2 -
      metrics.displayWidth / 2 +
      avatarOffset.x;

    const imageTop =
      AVATAR_CROP_SIZE / 2 -
      metrics.displayHeight / 2 +
      avatarOffset.y;

    const sourceX =
      Math.max(
        0,
        -imageLeft /
          metrics.scale,
      );

    const sourceY =
      Math.max(
        0,
        -imageTop /
          metrics.scale,
      );

    const sourceSize =
      AVATAR_CROP_SIZE /
      metrics.scale;

    const canvas =
      document.createElement(
        "canvas",
      );

    canvas.width = 800;
    canvas.height = 800;

    const context =
      canvas.getContext("2d");

    if (!context) {
      throw new Error(
        "Δεν ήταν δυνατή η επεξεργασία της εικόνας.",
      );
    }

    context.imageSmoothingEnabled =
      true;
    context.imageSmoothingQuality =
      "high";

    context.drawImage(
      image,
      sourceX,
      sourceY,
      sourceSize,
      sourceSize,
      0,
      0,
      800,
      800,
    );

    const blob =
      await new Promise<Blob | null>(
        (resolve) => {
          canvas.toBlob(
            resolve,
            "image/jpeg",
            0.9,
          );
        },
      );

    if (!blob) {
      throw new Error(
        "Δεν ήταν δυνατή η δημιουργία της φωτογραφίας.",
      );
    }

    return blob;
  }

  async function uploadCroppedAvatar() {
    if (!avatarCrop) {
      return;
    }

    setAvatarError("");

    try {
      setUploadingAvatar(true);

      const croppedBlob =
        await createCroppedAvatarBlob();

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        window.location.hash = "/login";
        return;
      }

      const signedResponse =
        await fetch(
          `/api/analytics?business_id=${encodeURIComponent(
            analytics.business_id,
          )}&view=business-avatar-upload`,
          {
            method: "POST",
            headers: {
              "Content-Type":
                "application/json",
              Authorization:
                `Bearer ${session.access_token}`,
            },
            body: JSON.stringify({
              content_type:
                "image/jpeg",
            }),
          },
        );

      const signedResult =
        await signedResponse.json();

      if (!signedResponse.ok) {
        throw new Error(
          signedResult.error ||
            "Δεν ήταν δυνατή η προετοιμασία του upload.",
        );
      }

      const objectPath =
        signedResult.path;

      const uploadToken =
        signedResult.token;

      if (
        typeof objectPath !==
          "string" ||
        typeof uploadToken !==
          "string"
      ) {
        throw new Error(
          "Το upload token δεν είναι έγκυρο.",
        );
      }

      const {
        error: uploadError,
      } = await supabase.storage
        .from("business-avatars")
        .uploadToSignedUrl(
          objectPath,
          uploadToken,
          croppedBlob,
          {
            contentType:
              "image/jpeg",
          },
        );

      if (uploadError) {
        throw uploadError;
      }

      const {
        data: publicData,
      } = supabase.storage
        .from("business-avatars")
        .getPublicUrl(objectPath);

      const profileImageUrl =
        `${publicData.publicUrl}?v=${Date.now()}`;

      const response = await fetch(
        `/api/analytics?business_id=${encodeURIComponent(
          analytics.business_id,
        )}&view=business-profile`,
        {
          method: "PATCH",
          headers: {
            "Content-Type":
              "application/json",
            Authorization:
              `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            profile_image_url:
              profileImageUrl,
          }),
        },
      );

      const result =
        await response.json();

      if (!response.ok) {
        throw new Error(
          result.error ||
            "Δεν ήταν δυνατή η ενημέρωση της φωτογραφίας.",
        );
      }

      onAnalyticsChange({
        ...analytics,
        business: {
          ...analytics.business,
          profile_image_url:
            profileImageUrl,
        },
      });

      closeAvatarCrop();
    } catch (error) {
      setAvatarError(
        error instanceof Error
          ? error.message
          : "Δεν ήταν δυνατή η αλλαγή φωτογραφίας.",
      );
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function openBillingPortal() {
    if (!subscription) {
      return;
    }

    setSubscriptionError("");

    try {
      setOpeningBillingPortal(true);

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        window.location.hash = "/login";
        return;
      }

      const controller =
        new AbortController();
      const timeout =
        window.setTimeout(
          () => controller.abort(),
          12000,
        );

      let response: Response;

      try {
        response = await fetch(
          `/api/analytics?business_id=${encodeURIComponent(
            analytics.business_id,
          )}&view=billing-portal`,
          {
            method: "POST",
            headers: {
              Authorization:
                `Bearer ${session.access_token}`,
            },
            signal:
              controller.signal,
          },
        );
      } finally {
        window.clearTimeout(
          timeout,
        );
      }

      const result =
        await response.json();

      if (!response.ok) {
        throw new Error(
          result.error ||
            "Δεν ήταν δυνατό να ανοίξει η διαχείριση πληρωμών.",
        );
      }

      if (
        typeof result.portal_url !==
        "string"
      ) {
        throw new Error(
          "Δεν επιστράφηκε έγκυρος σύνδεσμος πληρωμών.",
        );
      }

      window.location.assign(
        result.portal_url,
      );
    } catch (error) {
      setSubscriptionError(
        error instanceof DOMException &&
          error.name === "AbortError"
          ? "Η σύνδεση με το Stripe άργησε να απαντήσει. Δοκίμασε ξανά."
          : error instanceof Error
            ? error.message
            : "Δεν ήταν δυνατό να ανοίξει η διαχείριση πληρωμών.",
      );
      setOpeningBillingPortal(false);
    }
  }

  async function manageSubscription(
    action:
      | "cancel_subscription"
      | "resume_renewal",
  ) {
    if (!subscription) {
      return;
    }

    setSubscriptionError("");

    if (
      action === "cancel_subscription" &&
      !window.confirm(
        "Η συνδρομή θα παραμείνει ενεργή μέχρι το τέλος της ήδη πληρωμένης περιόδου και μετά δεν θα ανανεωθεί. Συνέχεια;",
      )
    ) {
      return;
    }

    try {
      setManagingSubscription(true);

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        window.location.hash = "/login";
        return;
      }

      const response = await fetch(
        `/api/analytics?business_id=${encodeURIComponent(
          analytics.business_id,
        )}&view=subscription`,
        {
          method: "PATCH",
          headers: {
            "Content-Type":
              "application/json",
            Authorization:
              `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            action,
          }),
        },
      );

      const result =
        await response.json();

      if (!response.ok) {
        throw new Error(
          result.error ||
            "Δεν ήταν δυνατή η ενημέρωση της συνδρομής.",
        );
      }

      const updatedSubscription = {
        ...subscription,
        ...result.subscription,
      };

      onAnalyticsChange({
        ...analytics,
        subscription:
          updatedSubscription,
      });

      if (
        updatedSubscription.billing_status ===
          "cancelled" &&
        updatedSubscription.access_status ===
          "suspended"
      ) {
        onSubscriptionBlocked(
          "cancelled",
        );
      }
    } catch (error) {
      setSubscriptionError(
        error instanceof Error
          ? error.message
          : "Δεν ήταν δυνατή η ενημέρωση της συνδρομής.",
      );
    } finally {
      setManagingSubscription(false);
    }
  }

  const includedServices =
    analytics.business
      .dashboard_modules
      .map((module) => {
        const labels: Record<
          ΠίνακαςModule,
          string
        > = {
          analytics: "Στατιστικά",
          reviews: "Αξιολογήσεις",
          menu: "Ψηφιακό μενού",
          nfc: "NFC κάρτες",
          appointments: "Ραντεβού",
      orders: "Παραγγελίες",
        };

        return labels[module];
      });

  return (
    <div className="space-y-6">
      {invoicePreviewHtml && (
        <div className="fixed inset-0 z-[12000] flex flex-col bg-[#EFEFED]">
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-black/10 bg-white px-4 sm:px-6">
            <div>
              <p className="text-[9px] font-black uppercase tracking-[0.2em] text-[#DC2727]">
                Παραστατικό
              </p>
              <p className="mt-0.5 text-[14px] font-black">
                Τιμολόγιο Zisto
              </p>
            </div>

            <button
              type="button"
              onClick={() =>
                setInvoicePreviewHtml(
                  null,
                )
              }
              className="grid h-10 w-10 place-items-center rounded-full border border-black/10 bg-white text-[18px] font-bold text-[#222] transition hover:bg-[#222] hover:text-white"
              aria-label="Κλείσιμο τιμολογίου"
            >
              ×
            </button>
          </div>

          <iframe
            title="Τιμολόγιο Zisto"
            srcDoc={
              invoicePreviewHtml
            }
            className="min-h-0 flex-1 border-0 bg-[#EFEFED]"
          />
        </div>
      )}

      {avatarCrop && (
        <div
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 px-4 py-6 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Περικοπή φωτογραφίας επιχείρησης"
          onMouseDown={(event) => {
            if (
              event.target ===
              event.currentTarget
            ) {
              closeAvatarCrop();
            }
          }}
        >
          <div className="w-full max-w-[430px] overflow-hidden rounded-[28px] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-black/8 px-6 py-5">
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.22em] text-[#DC2727]">
                  Φωτογραφία επιχείρησης
                </p>
                <h3 className="mt-1 text-[22px] font-black tracking-[-0.035em]">
                  Προσαρμογή φωτογραφίας
                </h3>
              </div>

              <button
                type="button"
                onClick={
                  closeAvatarCrop
                }
                disabled={
                  uploadingAvatar
                }
                className="grid h-10 w-10 place-items-center rounded-full border border-black/10 text-lg text-[#222]/55 transition hover:bg-[#F3F3F1] hover:text-[#222]"
                aria-label="Κλείσιμο"
              >
                ×
              </button>
            </div>

            <div className="flex flex-col items-center px-6 py-7">
              <div
                className="relative touch-none select-none overflow-hidden rounded-full bg-[#ECECEA] shadow-inner"
                style={{
                  width:
                    AVATAR_CROP_SIZE,
                  height:
                    AVATAR_CROP_SIZE,
                  cursor:
                    avatarDragRef.current
                      ? "grabbing"
                      : "grab",
                }}
                onPointerDown={
                  handleAvatarPointerDown
                }
                onPointerMove={
                  handleAvatarPointerMove
                }
                onPointerUp={
                  handleAvatarPointerEnd
                }
                onPointerCancel={
                  handleAvatarPointerEnd
                }
              >
                {(() => {
                  const metrics =
                    getAvatarCropMetrics();

                  if (!metrics) {
                    return null;
                  }

                  return (
                    <img
                      src={
                        avatarCrop.url
                      }
                      alt="Crop preview"
                      draggable={false}
                      className="pointer-events-none absolute left-1/2 top-1/2 max-w-none select-none"
                      style={{
                        width:
                          metrics.displayWidth,
                        height:
                          metrics.displayHeight,
                        transform: `translate(calc(-50% + ${avatarOffset.x}px), calc(-50% + ${avatarOffset.y}px))`,
                      }}
                    />
                  );
                })()}

                <div className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-inset ring-white/90" />
                <div className="pointer-events-none absolute inset-0 rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,0.08)]" />
              </div>

              <p className="mt-4 text-center text-[11px] text-[#222]/45">
                Σύρε τη φωτογραφία για να αλλάξεις θέση.
              </p>

              <div className="mt-7 w-full">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
                    Zoom
                  </span>
                  <span className="text-[10px] font-bold text-[#222]/45">
                    {Math.round(
                      avatarZoom *
                        100,
                    )}
                    %
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold text-[#222]/35">
                    −
                  </span>
                  <input
                    type="range"
                    min="1"
                    max="3"
                    step="0.01"
                    value={
                      avatarZoom
                    }
                    onChange={(event) =>
                      handleAvatarZoom(
                        Number(
                          event.target
                            .value,
                        ),
                      )
                    }
                    className="h-1.5 w-full cursor-pointer accent-[#222]"
                  />
                  <span className="text-sm font-bold text-[#222]/35">
                    +
                  </span>
                </div>
              </div>

              {avatarError && (
                <p className="mt-5 w-full rounded-[14px] bg-red-50 px-4 py-3 text-[11px] font-semibold text-red-700">
                  {avatarError}
                </p>
              )}
            </div>

            <div className="flex gap-3 border-t border-black/8 bg-[#F7F5F1] px-6 py-5">
              <button
                type="button"
                onClick={
                  closeAvatarCrop
                }
                disabled={
                  uploadingAvatar
                }
                className="flex-1 rounded-[16px] border border-black/10 bg-white px-5 py-4 text-[11px] font-black uppercase tracking-[0.12em] text-[#222] transition hover:border-[#222] disabled:opacity-50"
              >
                Ακύρωση
              </button>

              <button
                type="button"
                onClick={() =>
                  void uploadCroppedAvatar()
                }
                disabled={
                  uploadingAvatar
                }
                className="flex-1 rounded-[16px] bg-[#222] px-5 py-4 text-[11px] font-black uppercase tracking-[0.12em] text-white transition hover:bg-[#DC2727] disabled:opacity-50"
              >
                {uploadingAvatar
                  ? "Ανέβασμα..."
                  : "Upload"}
              </button>
            </div>
          </div>
        </div>
      )}

      <section className="overflow-hidden rounded-[26px] border border-black/10 bg-white">
        <div className="flex flex-col gap-6 p-6 md:flex-row md:items-center md:justify-between md:p-8">
          <div className="flex flex-col items-center gap-4 text-center md:flex-row md:items-center md:gap-5 md:text-left">
            <div className="relative h-20 w-20 shrink-0 aspect-square overflow-hidden rounded-full bg-[#DC2727] text-white shadow-sm">
              {analytics.business.profile_image_url ? (
                <img
                  src={
                    analytics.business
                      .profile_image_url
                  }
                  alt={
                    analytics.business.name
                  }
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="grid h-full w-full place-items-center text-2xl font-black">
                  {analytics.business.name
                    .charAt(0)
                    .toLocaleUpperCase(
                      "el-GR",
                    )}
                </div>
              )}
            </div>

            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
                Business Center
              </p>
              <h1 className="mt-2 text-[30px] font-black leading-[0.98] tracking-[-0.045em] md:text-[38px]">
                {analytics.business.name}
              </h1>
              <p className="mt-2 text-[12px] text-[#222]/45 md:mt-1">
                {
                  analytics.business
                    .location_name ??
                  "Zisto client"
                }
              </p>
            </div>
          </div>

          <label className="inline-flex w-full cursor-pointer items-center justify-center rounded-full border border-black/10 px-5 py-3 text-[10px] font-bold uppercase tracking-[0.14em] transition hover:border-[#222] hover:bg-[#222] hover:text-white md:w-auto">
            {uploadingAvatar
              ? "Ανέβασμα..."
              : "Αλλαγή φωτογραφίας"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={
                handleAvatarSelect
              }
              disabled={uploadingAvatar}
              className="hidden"
            />
          </label>
        </div>

        {avatarError && (
          <p className="mx-6 mb-6 rounded-[14px] bg-red-50 px-4 py-3 text-[11px] font-semibold text-red-700 md:mx-8">
            {avatarError}
          </p>
        )}

        <div className="flex gap-2 overflow-x-auto border-t border-black/8 bg-[#F7F5F1] p-2">
          {[
            {
              id: "profile" as const,
              label: "Προφίλ",
            },
            {
              id: "account" as const,
              label: "Λογαριασμός",
            },
            {
              id: "subscription" as const,
              label: "Συνδρομή Zisto",
            },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                setCenterTab(item.id)
              }
              className={`whitespace-nowrap rounded-[14px] px-5 py-3 text-[11px] font-bold transition ${
                centerTab === item.id
                  ? "bg-[#222] text-white"
                  : "text-[#222]/50 hover:bg-white hover:text-[#222]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {centerTab === "profile" && (
        <section className="rounded-[22px] border border-black/10 bg-white p-6 md:p-8">
          <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
            Προφίλ επιχείρησης
          </p>

          <h2 className="mt-3 text-[28px] font-black tracking-[-0.04em]">
            Στοιχεία επιχείρησης
          </h2>

          <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-[16px] bg-[#F6F6F4] p-5">
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
                Επωνυμία
              </p>
              <p className="mt-3 text-[15px] font-bold">
                {analytics.business.name}
              </p>
            </div>

            <div className="rounded-[16px] bg-[#F6F6F4] p-5">
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
                Τοποθεσία
              </p>
              <p className="mt-3 text-[15px] font-bold">
                {
                  analytics.business
                    .location_name ??
                  "Δεν έχει οριστεί"
                }
              </p>
            </div>
          </div>

          <div className="mt-5 rounded-[16px] border border-[#DC2727]/15 bg-[#DC2727]/5 p-5">
            <p className="text-[11px] leading-relaxed text-[#222]/55">
              Για αλλαγή επωνυμίας,
              τοποθεσίας ή σύνδεσης με
              διαφορετικό project,
              επικοινώνησε με τη Zisto.
            </p>
          </div>
        </section>
      )}

      {centerTab === "account" && (
        <>
          <section className="rounded-[22px] border border-black/10 bg-white p-6 md:p-8">
            <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
              Λογαριασμός
            </p>

            <h2 className="mt-3 text-[28px] font-black tracking-[-0.04em]">
              Στοιχεία χρήστη
            </h2>

            <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-[16px] bg-[#F6F6F4] p-5">
                <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
                  Email
                </p>
                <p className="mt-3 break-all text-[14px] font-bold">
                  {userEmail}
                </p>
              </div>

              <div className="rounded-[16px] bg-[#F6F6F4] p-5">
                <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
                  Ρόλος
                </p>
                <p className="mt-3 text-[14px] font-bold">
                  {
                    roleLabels[
                      membershipRole
                    ] ?? membershipRole
                  }
                </p>
              </div>
            </div>
          </section>

          {membershipRole === "owner" && (
            <section className="rounded-[22px] border border-black/10 bg-white p-6 md:p-8">
              <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
                Στοιχεία χρέωσης
              </p>

              <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h2 className="text-[28px] font-black tracking-[-0.04em]">
                    Στοιχεία τιμολόγησης
                  </h2>
                  <p className="mt-2 max-w-2xl text-[12px] leading-relaxed text-[#222]/45">
                    Τα στοιχεία που θα χρησιμοποιούνται για παραστατικά και ηλεκτρονική τιμολόγηση. Μπορείς να τα συμπληρώσεις ή να τα αλλάξεις αργότερα.
                  </p>
                </div>

                <span className="rounded-full bg-[#F6F6F4] px-4 py-2 text-[9px] font-bold uppercase tracking-[0.14em] text-[#222]/40">
                  Μόνο για ιδιοκτήτη
                </span>
              </div>

              {loadingBillingProfile ? (
                <div className="mt-8 rounded-[16px] bg-[#F6F6F4] px-5 py-8 text-[12px] font-semibold text-[#222]/45">
                  Φόρτωση στοιχείων...
                </div>
              ) : (
                <form
                  onSubmit={
                    saveBillingProfile
                  }
                  className="mt-8"
                >
                  <fieldset
                    disabled={!editingBillingProfile}
                    className={`grid grid-cols-1 gap-4 transition md:grid-cols-2 ${
                      editingBillingProfile
                        ? "opacity-100"
                        : "opacity-55"
                    }`}
                  >
                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/40">
                        Τύπος πελάτη
                      </span>
                      <select
                        value={
                          billingProfile.customer_type
                        }
                        onChange={(event) =>
                          setBillingProfile(
                            (current) => ({
                              ...current,
                              customer_type:
                                event.target.value,
                            }),
                          )
                        }
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-4 text-[13px] font-semibold outline-none focus:border-[#222]"
                      >
                        <option value="business">
                          Επιχείρηση
                        </option>
                        <option value="individual">
                          Ιδιώτης
                        </option>
                      </select>
                    </label>

                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/40">
                        Email παραστατικών
                      </span>
                      <input
                        type="email"
                        value={
                          billingProfile.invoice_email
                        }
                        onChange={(event) =>
                          setBillingProfile(
                            (current) => ({
                              ...current,
                              invoice_email:
                                event.target.value,
                            }),
                          )
                        }
                        placeholder="billing@example.gr"
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-4 text-[13px] font-semibold outline-none focus:border-[#222]"
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/40">
                        Επωνυμία
                      </span>
                      <input
                        value={
                          billingProfile.legal_name
                        }
                        onChange={(event) =>
                          setBillingProfile(
                            (current) => ({
                              ...current,
                              legal_name:
                                event.target.value,
                            }),
                          )
                        }
                        placeholder="Νομική επωνυμία"
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-4 text-[13px] font-semibold outline-none focus:border-[#222]"
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/40">
                        Διακριτικός τίτλος
                      </span>
                      <input
                        value={
                          billingProfile.trade_name
                        }
                        onChange={(event) =>
                          setBillingProfile(
                            (current) => ({
                              ...current,
                              trade_name:
                                event.target.value,
                            }),
                          )
                        }
                        placeholder={analytics.business.name}
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-4 text-[13px] font-semibold outline-none focus:border-[#222]"
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/40">
                        ΑΦΜ
                      </span>
                      <input
                        value={
                          billingProfile.tax_id
                        }
                        onChange={(event) =>
                          setBillingProfile(
                            (current) => ({
                              ...current,
                              tax_id:
                                event.target.value,
                            }),
                          )
                        }
                        placeholder="π.χ. 123456789"
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-4 text-[13px] font-semibold outline-none focus:border-[#222]"
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/40">
                        ΔΟΥ
                      </span>
                      <input
                        value={
                          billingProfile.tax_office
                        }
                        onChange={(event) =>
                          setBillingProfile(
                            (current) => ({
                              ...current,
                              tax_office:
                                event.target.value,
                            }),
                          )
                        }
                        placeholder="Αρμόδια ΔΟΥ"
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-4 text-[13px] font-semibold outline-none focus:border-[#222]"
                      />
                    </label>

                    <label className="space-y-2 md:col-span-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/40">
                        Δραστηριότητα
                      </span>
                      <input
                        value={
                          billingProfile.activity
                        }
                        onChange={(event) =>
                          setBillingProfile(
                            (current) => ({
                              ...current,
                              activity:
                                event.target.value,
                            }),
                          )
                        }
                        placeholder="Περιγραφή δραστηριότητας / επαγγέλματος"
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-4 text-[13px] font-semibold outline-none focus:border-[#222]"
                      />
                    </label>

                    <label className="space-y-2 md:col-span-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/40">
                        Διεύθυνση
                      </span>
                      <input
                        value={
                          billingProfile.address_line1
                        }
                        onChange={(event) =>
                          setBillingProfile(
                            (current) => ({
                              ...current,
                              address_line1:
                                event.target.value,
                            }),
                          )
                        }
                        placeholder="Οδός και αριθμός"
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-4 text-[13px] font-semibold outline-none focus:border-[#222]"
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/40">
                        Πόλη
                      </span>
                      <SearchableSelect
                        value={
                          billingProfile.city
                        }
                        onChange={(city) =>
                          setBillingProfile(
                            (current) => ({
                              ...current,
                              city,
                            }),
                          )
                        }
                        loadOptions={
                          loadGreekSettlements
                        }
                        placeholder="Αναζήτησε πόλη ή οικισμό"
                        emptyMessage="Δεν βρέθηκε πόλη ή οικισμός."
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/40">
                        Τ.Κ.
                      </span>
                      <input
                        value={
                          billingProfile.postal_code
                        }
                        onChange={(event) =>
                          setBillingProfile(
                            (current) => ({
                              ...current,
                              postal_code:
                                event.target.value,
                            }),
                          )
                        }
                        placeholder="Ταχυδρομικός κώδικας"
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-4 text-[13px] font-semibold outline-none focus:border-[#222]"
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/40">
                        Περιφέρεια
                      </span>
                      <SearchableSelect
                        value={
                          billingProfile.region
                        }
                        onChange={(
                          region,
                        ) =>
                          setBillingProfile(
                            (current) => ({
                              ...current,
                              region,
                            }),
                          )
                        }
                        options={
                          GREEK_REGIONS
                        }
                        placeholder="Αναζήτησε περιφέρεια"
                        emptyMessage="Δεν βρέθηκε περιφέρεια."
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/40">
                        Χώρα
                      </span>
                      <input
                        value={
                          billingProfile.country_code
                        }
                        onChange={(event) =>
                          setBillingProfile(
                            (current) => ({
                              ...current,
                              country_code:
                                event.target.value
                                  .toUpperCase()
                                  .slice(0, 2),
                            }),
                          )
                        }
                        placeholder="GR"
                        maxLength={2}
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-4 text-[13px] font-semibold uppercase outline-none focus:border-[#222]"
                      />
                    </label>
                  </fieldset>

                  {billingProfileError && (
                    <p className="mt-5 rounded-[14px] bg-red-50 px-4 py-3 text-[11px] font-semibold text-red-700">
                      {billingProfileError}
                    </p>
                  )}

                  {billingProfileSuccess && (
                    <p className="mt-5 rounded-[14px] bg-green-50 px-4 py-3 text-[11px] font-semibold text-green-700">
                      {billingProfileSuccess}
                    </p>
                  )}

                  {editingBillingProfile ? (
                    <button
                      type="submit"
                      disabled={savingBillingProfile}
                      className="mt-7 rounded-full bg-[#222] px-6 py-4 text-[10px] font-bold uppercase tracking-[0.16em] text-white transition hover:bg-[#DC2727] disabled:opacity-50"
                    >
                      {savingBillingProfile
                        ? "Αποθήκευση..."
                        : "Αποθήκευση αλλαγών"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.preventDefault();
                        setBillingProfileError("");
                        setBillingProfileSuccess("");
                        setEditingBillingProfile(true);
                      }}
                      className="mt-7 rounded-full bg-[#222] px-6 py-4 text-[10px] font-bold uppercase tracking-[0.16em] text-white transition hover:bg-[#DC2727]"
                    >
                      Επεξεργασία
                    </button>
                  )}
                </form>
              )}
            </section>
          )}

          <section className="rounded-[22px] border border-black/10 bg-white p-6 md:p-8">
            <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
              Ασφάλεια
            </p>

            <h2 className="mt-3 text-[28px] font-black tracking-[-0.04em]">
              Αλλαγή κωδικού
            </h2>

            <form
              onSubmit={
                handlePasswordUpdate
              }
              className="mt-8 max-w-2xl"
            >
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <input
                  type={
                    showPassword
                      ? "text"
                      : "password"
                  }
                  value={newPassword}
                  onChange={(event) =>
                    setNewPassword(
                      event.target.value,
                    )
                  }
                  placeholder="Νέος κωδικός"
                  minLength={8}
                  required
                  className="rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-4 text-[14px] font-semibold outline-none focus:border-[#222]"
                />
                <input
                  type={
                    showPassword
                      ? "text"
                      : "password"
                  }
                  value={
                    confirmPassword
                  }
                  onChange={(event) =>
                    setConfirmPassword(
                      event.target.value,
                    )
                  }
                  placeholder="Επιβεβαίωση"
                  minLength={8}
                  required
                  className="rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-4 text-[14px] font-semibold outline-none focus:border-[#222]"
                />
              </div>

              <label className="mt-5 flex cursor-pointer items-center gap-3 text-[11px] font-semibold text-[#222]/50">
                <input
                  type="checkbox"
                  checked={showPassword}
                  onChange={(event) =>
                    setShowPassword(
                      event.target
                        .checked,
                    )
                  }
                  className="h-4 w-4 accent-[#DC2727]"
                />
                Εμφάνιση κωδικών
              </label>

              {passwordError && (
                <p className="mt-5 rounded-[14px] bg-red-50 px-4 py-3 text-[11px] font-semibold text-red-700">
                  {passwordError}
                </p>
              )}

              {passwordSuccess && (
                <p className="mt-5 rounded-[14px] bg-green-50 px-4 py-3 text-[11px] font-semibold text-green-700">
                  {passwordSuccess}
                </p>
              )}

              <button
                type="submit"
                disabled={
                  savingPassword
                }
                className="mt-7 rounded-full bg-[#222] px-6 py-4 text-[10px] font-bold uppercase tracking-[0.16em] text-white transition hover:bg-[#DC2727] disabled:opacity-50"
              >
                {savingPassword
                  ? "Αποθήκευση..."
                  : "Αλλαγή κωδικού"}
              </button>
            </form>
          </section>

          <section className="rounded-[22px] border border-red-200 bg-red-50 p-6 md:p-8">
            <h2 className="text-[22px] font-black">
              Αποσύνδεση
            </h2>
            <button
              type="button"
              onClick={() => {
                void onLogout();
              }}
              className="mt-5 rounded-full border border-red-200 bg-white px-6 py-4 text-[10px] font-bold uppercase tracking-[0.16em] text-red-600 transition hover:bg-red-600 hover:text-white"
            >
              Αποσύνδεση
            </button>
          </section>
        </>
      )}

      {centerTab === "subscription" && (
        <section className="rounded-[22px] border border-black/10 bg-white p-6 md:p-8">
          <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
            Χρεώσεις Zisto
          </p>

          <div className="mt-3 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-[28px] font-black tracking-[-0.04em]">
                Η συνδρομή σου
              </h2>
              <p className="mt-2 text-[12px] leading-relaxed text-[#222]/45">
                Όλα τα στοιχεία της
                συμφωνίας σου με τη Zisto
                σε ένα σημείο.
              </p>
            </div>

            {subscription && (
              <span className={`w-fit rounded-full px-4 py-2 text-[9px] font-black uppercase tracking-[0.14em] ${
                subscription.access_status ===
                "suspended"
                  ? "bg-red-100 text-red-700"
                  : subscription.billing_status ===
                    "past_due"
                    ? "bg-amber-100 text-amber-700"
                    : "bg-green-100 text-green-700"
              }`}>
                {
                  subscription
                    .cancel_at_period_end
                    ? "Λήγει στην επόμενη ανανέωση"
                    : subscription
                          .billing_status ===
                        "active"
                      ? "Ενεργή"
                      : subscription
                          .billing_status
                }
              </span>
            )}
          </div>

          {!subscription ? (
            <div className="mt-8 rounded-[18px] bg-[#F6F6F4] p-6">
              <p className="text-sm font-bold">
                Δεν υπάρχει ενεργή
                συνδρομή για αυτή την
                επιχείρηση.
              </p>
            </div>
          ) : (
            <>
              <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-[16px] bg-[#F6F6F4] p-5">
                  <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
                    Χρέωση
                  </p>
                  <p className="mt-3 text-[20px] font-black">
                    {formatMoney(
                      Math.round(
                        subscription
                          .amount_cents *
                          (1 +
                            Number(
                              subscription
                                .vat_rate,
                            ) /
                              100),
                      ),
                      subscription
                        .currency,
                    )}
                  </p>
                  <p className="mt-1 text-[10px] text-[#222]/40">
                    {intervalLabel(
                      subscription
                        .billing_interval_months,
                    )}{" "}
                    · με ΦΠΑ
                  </p>
                </div>

                <div className="rounded-[16px] bg-[#F6F6F4] p-5">
                  <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
                    Πελάτης Zisto
                  </p>
                  <p className="mt-3 text-[15px] font-black">
                    {subscriptionAgeText(
                      subscription.starts_at,
                    )}
                  </p>
                  <p className="mt-1 text-[10px] text-[#222]/40">
                    Από{" "}
                    {formatDate(
                      subscription.starts_at,
                    )}
                  </p>
                </div>

                <div className="rounded-[16px] bg-[#F6F6F4] p-5">
                  <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
                    Επόμενη χρέωση
                  </p>
                  <p className="mt-3 text-[15px] font-black">
                    {formatDate(
                      subscription
                        .next_billing_at,
                    )}
                  </p>
                </div>

                <div className="rounded-[16px] bg-[#F6F6F4] p-5">
                  <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
                    Email χρέωσης
                  </p>
                  <p className="mt-3 break-all text-[13px] font-black">
                    {subscription
                      .billing_email ??
                      "—"}
                  </p>
                </div>
              </div>

              <div className="mt-6 rounded-[18px] border border-black/8 p-6">
                <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
                  Τι περιλαμβάνει η Zisto
                </p>

                <div className="mt-4 flex flex-wrap gap-2">
                  {includedServices.map(
                    (service) => (
                      <span
                        key={service}
                        className="rounded-full bg-[#F6F6F4] px-4 py-2 text-[11px] font-bold text-[#222]/70"
                      >
                        {service}
                      </span>
                    ),
                  )}
                </div>
              </div>

              {subscription
                .cancel_at_period_end && (
                <div className="mt-6 rounded-[18px] border border-amber-200 bg-amber-50 p-5">
                  <p className="text-[12px] font-bold text-amber-900">
                    Η αυτόματη ανανέωση έχει
                    ακυρωθεί.
                  </p>
                  <p className="mt-2 text-[11px] leading-relaxed text-amber-800/70">
                    Η υπηρεσία παραμένει
                    ενεργή έως{" "}
                    {formatDate(
                      subscription
                        .next_billing_at,
                    )}
                    . Μπορείς να συνεχίσεις
                    την ανανέωση πριν από
                    αυτή την ημερομηνία.
                  </p>
                </div>
              )}

              {subscriptionError && (
                <p className="mt-6 rounded-[14px] bg-red-50 px-4 py-3 text-[11px] font-semibold text-red-700">
                  {subscriptionError}
                </p>
              )}

              {membershipRole ===
                "owner" && (
                  <div className="mt-6 rounded-[18px] border border-black/8">
                    <div className="flex flex-col gap-3 border-b border-black/8 p-5 sm:flex-row sm:items-end sm:justify-between">
                      <div>
                        <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
                          Ιστορικό χρεώσεων
                        </p>
                        <h3 className="mt-2 text-[20px] font-black tracking-[-0.03em]">
                          Παραστατικά & πληρωμές
                        </h3>
                      </div>

                      <p className="text-[10px] text-[#222]/35">
                        Τελευταία 50 παραστατικά
                      </p>
                    </div>

                    {loadingBillingHistory ? (
                      <div className="p-6 text-[12px] font-semibold text-[#222]/40">
                        Φόρτωση ιστορικού...
                      </div>
                    ) : billingHistoryError ? (
                      <div className="p-6">
                        <p className="rounded-[14px] bg-red-50 px-4 py-3 text-[11px] font-semibold text-red-700">
                          {billingHistoryError}
                        </p>
                      </div>
                    ) : billingDocuments.length ===
                      0 ? (
                      <div className="p-6">
                        <p className="text-[13px] font-bold">
                          Δεν υπάρχουν ακόμη παραστατικά.
                        </p>
                        <p className="mt-2 text-[11px] leading-relaxed text-[#222]/40">
                          Μόλις ολοκληρωθεί μια χρέωση, θα εμφανιστεί εδώ αυτόματα.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-black/8">
                        {billingDocuments.map(
                          (document) => {
                            const statusLabels: Record<
                              string,
                              string
                            > = {
                              paid:
                                "Πληρώθηκε",
                              open:
                                "Εκκρεμεί",
                              draft:
                                "Πρόχειρο",
                              void:
                                "Ακυρώθηκε",
                              uncollectible:
                                "Μη εισπράξιμο",
                              refunded:
                                "Επιστροφή",
                            };

                            const statusClass =
                              document.status ===
                              "paid"
                                ? "bg-green-100 text-green-700"
                                : document.status ===
                                    "open"
                                  ? "bg-amber-100 text-amber-700"
                                  : document.status ===
                                      "void"
                                    ? "bg-red-50 text-red-600"
                                    : "bg-[#F6F6F4] text-[#222]/55";

                            const documentUrl =
                              document.pdf_url ??
                              document.hosted_url;

                            return (
                              <div
                                key={
                                  document.id
                                }
                                className="grid gap-4 p-5 md:grid-cols-[1.2fr_0.9fr_0.8fr_auto] md:items-center"
                              >
                                <div>
                                  <p className="text-[12px] font-black">
                                    {document.document_number ??
                                      "Παραστατικό Zisto"}
                                  </p>
                                  <p className="mt-1 text-[10px] text-[#222]/40">
                                    {formatDate(
                                      document.issued_at ??
                                        document.created_at,
                                    )}
                                  </p>
                                </div>

                                <div>
                                  <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#222]/30">
                                    Περίοδος
                                  </p>
                                  <p className="mt-1 text-[11px] font-bold">
                                    {document.period_start
                                      ? formatDate(
                                          document.period_start,
                                        )
                                      : "—"}
                                    {document.period_end
                                      ? ` → ${formatDate(
                                          document.period_end,
                                        )}`
                                      : ""}
                                  </p>
                                </div>

                                <div className="flex items-center gap-3 md:block">
                                  <p className="text-[15px] font-black">
                                    {formatMoney(
                                      document.total_cents,
                                      document.currency,
                                    )}
                                  </p>
                                  <span
                                    className={`mt-1 inline-flex rounded-full px-3 py-1.5 text-[8px] font-black uppercase tracking-[0.12em] ${statusClass}`}
                                  >
                                    {statusLabels[
                                      document.status
                                    ] ??
                                      document.status}
                                  </span>
                                </div>

                                <div className="flex flex-col gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openZistoInvoice(
                                        document,
                                      )
                                    }
                                    className="inline-flex justify-center rounded-full bg-[#222] px-4 py-3 text-[9px] font-bold uppercase tracking-[0.12em] text-white transition hover:bg-[#DC2727]"
                                  >
                                    Τιμολόγιο Zisto
                                  </button>

                                  {documentUrl && (
                                    <a
                                      href={
                                        documentUrl
                                      }
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-center text-[8px] font-bold uppercase tracking-[0.1em] text-[#222]/35 underline underline-offset-2"
                                    >
                                      Stripe PDF
                                    </a>
                                  )}
                                </div>
                              </div>
                            );
                          },
                        )}
                      </div>
                    )}
                  </div>
                )}

              {membershipRole ===
                "owner" && (
                  <div className="mt-8 flex flex-col gap-3 border-t border-black/8 pt-6 sm:flex-row">
                    {subscription.billing_status ===
                    "cancelled" &&
                    !subscription.stripe_subscription_id ? (
                      <span className="rounded-full bg-red-50 px-5 py-4 text-[10px] font-bold uppercase tracking-[0.15em] text-red-600">
                        Η συνδρομή ακυρώθηκε
                      </span>
                    ) : subscription
                      .cancel_at_period_end ? (
                      <button
                        type="button"
                        disabled={
                          managingSubscription
                        }
                        onClick={() =>
                          void manageSubscription(
                            "resume_renewal",
                          )
                        }
                        className="rounded-full bg-[#222] px-6 py-4 text-[10px] font-bold uppercase tracking-[0.15em] text-white transition hover:bg-[#DC2727] disabled:opacity-50"
                      >
                        {managingSubscription
                          ? "Ενημέρωση..."
                          : "Συνέχιση ανανέωσης"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={
                          managingSubscription
                        }
                        onClick={() =>
                          void manageSubscription(
                            "cancel_subscription",
                          )
                        }
                        className="rounded-full border border-red-200 bg-white px-6 py-4 text-[10px] font-bold uppercase tracking-[0.15em] text-red-600 transition hover:bg-red-600 hover:text-white disabled:opacity-50"
                      >
                        {managingSubscription
                          ? "Ενημέρωση..."
                          : "Ακύρωση συνδρομής"}
                      </button>
                    )}

                    {subscription
                      .stripe_customer_id && (
                      <button
                        type="button"
                        disabled={
                          openingBillingPortal
                        }
                        onClick={() =>
                          void openBillingPortal()
                        }
                        className="rounded-full border border-black/10 bg-white px-6 py-4 text-center text-[10px] font-bold uppercase tracking-[0.15em] text-[#222] transition hover:border-[#222] hover:bg-[#222] hover:text-white disabled:opacity-50"
                      >
                        {openingBillingPortal
                          ? "Άνοιγμα..."
                          : "Πληρωμές & παραστατικά"}
                      </button>
                    )}

                    <a
                      href="/#/payments"
                      className="rounded-full border border-black/10 px-6 py-4 text-center text-[10px] font-bold uppercase tracking-[0.15em] text-[#222]/60 transition hover:border-[#222] hover:text-[#222]"
                    >
                      Πολιτική πληρωμών
                    </a>
                  </div>
                )}
            </>
          )}
        </section>
      )}
    </div>
  );
}

function SortableCard({
  card,
  children,
}: {
  card: NfcCard;
  children: ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: card.id,
  });

  const sortableStyle: CSSProperties = {
    transform: transform
      ? CSS.Transform.toString(transform)
      : undefined,
    transition: transition ?? undefined,
    position: "relative",
    zIndex: isDragging ? 50 : undefined,
    opacity: isDragging ? 0.7 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={sortableStyle}
      className={
        isDragging
          ? "relative rounded-[22px] shadow-2xl"
          : "relative"
      }
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        className="absolute right-5 top-5 z-30 grid h-10 w-10 touch-none cursor-grab place-items-center rounded-full border border-black/10 bg-white text-[#222]/45 transition hover:border-[#222]/30 hover:text-[#222] active:cursor-grabbing"
        aria-label={`Μετακίνηση ${card.name}`}
        title="Σύρε για αλλαγή σειράς"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="9" cy="5" r="1" />
          <circle cx="9" cy="12" r="1" />
          <circle cx="9" cy="19" r="1" />
          <circle cx="15" cy="5" r="1" />
          <circle cx="15" cy="12" r="1" />
          <circle cx="15" cy="19" r="1" />
        </svg>
      </button>

      {children}
    </div>
  );
}

function NfcCardsTab({
  cards,
  loading,
  error,
  businessId,
  onCardUpdated,
  onCardDeleted,
}: {
  cards: NfcCard[];
  loading: boolean;
  error: string | null;
  businessId?: string | null;
  onCardUpdated: (card: NfcCard) => void;
  onCardDeleted: (cardId: string) => void;
}) {
  const [selectedCard, setSelectedCard] =
    useState<NfcCard | null>(null);
  
  const [drawerOpen, setDrawerOpen] =
    useState(false);
  
  const [analyticsCard, setAnalyticsCard] =
    useState<NfcCard | null>(null);
  
  const [cardAnalytics, setCardAnalytics] =
    useState<any>(null);
  
  const [cardAnalyticsLoading, setCardAnalyticsLoading] =
    useState(false);
  const [activityTab, setActivityTab] =
    useState<"menu" | "review" | "reservations">("menu");
  const [selectedAnalyticsDate, setSelectedAnalyticsDate] = useState("");
  const [analyticsCalendarMonth, setAnalyticsCalendarMonth] = useState(new Date());
  const [reservationRows, setReservationRows] =
    useState<Array<{ id: string; customer_name: string; party_size: number; starts_at: string; status: string }>>([]);
  const [reservationLoading, setReservationLoading] =
    useState(false);
  const [reservationTableFound, setReservationTableFound] =
    useState<boolean | null>(null);
  const [reservationError, setReservationError] =
    useState("");

  const [editingCard, setEditingCard] =
    useState<NfcCard | null>(null);

  useEffect(() => {
  if (!analyticsCard) {
    setCardAnalytics(null);
    return;
  }

  let cancelled = false;

  async function loadCardAnalytics({ initial, signal }: { initial: boolean; signal: AbortSignal }) {
    try {
      if (initial) setCardAnalyticsLoading(true);

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        window.location.hash = "/login";
        return;
      }

      const params =
        new URLSearchParams({
          card_id: analyticsCard.id,
        });

      if (businessId) {
        params.set(
          "business_id",
          businessId,
        );
      }

      const calendarMonthKey = [
        analyticsCalendarMonth.getFullYear(),
        String(analyticsCalendarMonth.getMonth() + 1).padStart(2, "0"),
      ].join("-");
      params.set("month", calendarMonthKey);
      if (selectedAnalyticsDate) {
        params.set("date", selectedAnalyticsDate);
      } else {
        params.set("period", "7d");
      }

      const response = await fetch(
  `/api/cards?analytics=card&${params.toString()}`,
        {
          method: "GET",
          headers: {
            Authorization:
              `Bearer ${session.access_token}`,
          },
          cache: "no-store",
          signal,
        },
      );

      const result =
        await response.json();

      if (!response.ok) {
        throw new Error(
          result.error ||
            "Δεν ήταν δυνατή η φόρτωση των στατιστικών.",
        );
      }

      if (!cancelled && !signal.aborted) {
        setCardAnalytics(result);
      }
    } catch (error) {
      if (signal.aborted) return;
      console.error(
        "Card analytics loading failed:",
        error,
      );

      if (!cancelled && !signal.aborted && initial) {
        setCardAnalytics(null);
      }
    } finally {
      if (!cancelled && !signal.aborted) {
        setCardAnalyticsLoading(false);
      }
    }
  }

  const stopRefresh = startLiveRefresh(loadCardAnalytics);

  return () => {
    cancelled = true;
    stopRefresh();
  };
}, [
  analyticsCard?.id,
  selectedAnalyticsDate,
  analyticsCalendarMonth,
  businessId,
]);

  useEffect(() => {
    if (!analyticsCard || activityTab !== "reservations" || !businessId) {
      setReservationRows([]);
      setReservationTableFound(null);
      setReservationError("");
      return;
    }

    let cancelled = false;
    let loadingRequest = false;

    const loadReservations = async () => {
      if (loadingRequest) return;
      loadingRequest = true;
      if (!cancelled) setReservationLoading(true);
      try {
        const { data: table, error: tableError } = await supabase
          .from("restaurant_tables")
          .select("id")
          .eq("business_id", businessId)
          .eq("name", analyticsCard.name)
          .limit(1)
          .maybeSingle();
        if (tableError) throw tableError;
        if (!table) {
          if (!cancelled) {
            setReservationTableFound(false);
            setReservationRows([]);
            setReservationError("");
          }
          return;
        }

        const { data: assignments, error: assignmentError } = await supabase
          .from("restaurant_reservation_table_assignments")
          .select("reservation_id")
          .eq("business_id", businessId)
          .eq("table_id", table.id)
          .is("released_at", null);
        if (assignmentError) throw assignmentError;
        const reservationIds = [...new Set((assignments ?? []).map((row) => row.reservation_id).filter(Boolean))];

        let rows: Array<{ id: string; customer_name: string; party_size: number; starts_at: string; status: string }> = [];
        if (reservationIds.length) {
          const { data, error: reservationsError } = await supabase
            .from("restaurant_reservations")
            .select("id,customer_name,party_size,starts_at,status")
            .eq("business_id", businessId)
            .in("id", reservationIds)
            .order("starts_at", { ascending: false })
            .limit(30);
          if (reservationsError) throw reservationsError;
          rows = data ?? [];
        }

        if (!cancelled) {
          setReservationTableFound(true);
          setReservationRows(rows);
          setReservationError("");
        }
      } catch (error) {
        if (!cancelled) {
          setReservationError(error instanceof Error ? error.message : "Δεν φορτώθηκαν οι κρατήσεις.");
        }
      } finally {
        loadingRequest = false;
        if (!cancelled) setReservationLoading(false);
      }
    };

    void loadReservations();
    const interval = window.setInterval(() => void loadReservations(), 30000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [analyticsCard?.id, analyticsCard?.name, activityTab, businessId]);

  const [orderedCards, setOrderedCards] =
    useState<NfcCard[]>(cards);
  
  useEffect(() => {
    setOrderedCards(cards);
  }, [cards]);

  async function handleDragEnd(event: DragEndEvent) {
  const { active, over } = event;

  if (!over || active.id === over.id) {
    return;
  }

  const oldIndex = orderedCards.findIndex(
    (card) => card.id === active.id,
  );

  const newIndex = orderedCards.findIndex(
    (card) => card.id === over.id,
  );

  if (oldIndex === -1 || newIndex === -1) {
    return;
  }

  const previousCards = orderedCards;

  const reorderedCards = arrayMove(
    orderedCards,
    oldIndex,
    newIndex,
  );

  setOrderedCards(reorderedCards);

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      window.location.hash = "/login";
      return;
    }

    const businessQuery = businessId
      ? `&business_id=${encodeURIComponent(
          businessId,
        )}`
      : "";

    for (
      let index = 0;
      index < reorderedCards.length;
      index += 1
    ) {
      const card = reorderedCards[index];

      const response = await fetch(
        `/api/cards?card_id=${encodeURIComponent(
          card.id,
        )}${businessQuery}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization:
              `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            sort_order: index,
          }),
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error ||
            "Απέτυχε η αποθήκευση της σειράς",
        );
      }
    }
  } catch (error) {
    console.error(
      "Failed to save card order:",
      error,
    );

    setOrderedCards(previousCards);

    window.alert(
      error instanceof Error
        ? error.message
        : "Απέτυχε η αποθήκευση της σειράς",
    );
  }
}
  
  const [editingName, setEditingName] =
    useState("");
  
  const [savingEdit, setSavingEdit] =
    useState(false);
  
  const [editError, setEditError] =
    useState<string | null>(null);
  
  const [copiedCardId, setCopiedCardId] =
    useState<string | null>(null);
  
  const [deletingCardId, setDeletingCardId] = useState<string | null>(null);
  const deletingCardRef = useRef(false);

  async function deleteCard(cardId: string) {
    if (deletingCardRef.current || !window.confirm("Θέλεις σίγουρα να διαγράψεις αυτό το τραπέζι;")) return;
    deletingCardRef.current = true;
    setDeletingCardId(cardId);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Η σύνδεσή σου έληξε. Συνδέσου ξανά.");
      const params = new URLSearchParams({ card_id: cardId });
      if (businessId) params.set("business_id", businessId);
      const response = await fetch(`/api/cards?${params.toString()}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.success !== true || result?.deleted_id !== cardId) {
        throw new Error(result?.error || "Απέτυχε η διαγραφή.");
      }
      onCardDeleted(cardId);
      setSelectedCard(current => current?.id === cardId ? null : current);
      setAnalyticsCard(current => current?.id === cardId ? null : current);
      setEditingCard(current => current?.id === cardId ? null : current);
      setDrawerOpen(false);
    } catch (error) {
      alert(error instanceof Error ? error.message : "Απέτυχε η διαγραφή.");
    } finally {
      deletingCardRef.current = false;
      setDeletingCardId(null);
    }
  }

  async function updateCardName(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
  
    if (!editingCard) {
      return;
    }
  
    const cleanName =
      editingName.trim();
  
    if (!cleanName) {
      setEditError(
        "Γράψε ένα όνομα.",
      );
      return;
    }
  
    try {
      setSavingEdit(true);
      setEditError(null);
  
      const {
        data: { session },
      } = await supabase.auth.getSession();
  
      if (!session) {
        window.location.hash = "/login";
        return;
      }
  
      const businessQuery =
        businessId
          ? `&business_id=${encodeURIComponent(
              businessId,
            )}`
          : "";
  
      const response = await fetch(
        `/api/cards?card_id=${encodeURIComponent(
          editingCard.id,
        )}${businessQuery}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type":
              "application/json",
            Authorization:
              `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            name: cleanName,
          }),
        },
      );
  
      const responseText =
        await response.text();
  
      let result: {
        card?: Partial<NfcCard>;
        error?: string;
      };
  
      try {
        result = responseText
          ? JSON.parse(responseText)
          : {};
      } catch {
        throw new Error(
          responseText ||
            "Το API επέστρεψε μη έγκυρη απάντηση.",
        );
      }
  
      if (!response.ok || !result.card) {
        throw new Error(
          result.error ||
            "Απέτυχε η αλλαγή ονόματος.",
        );
      }
  
      onCardUpdated({
        ...editingCard,
        ...result.card,
        name: cleanName,
      });
  
      setEditingCard(null);
      setEditingName("");
    } catch (error) {
      setEditError(
        error instanceof Error
          ? error.message
          : "Παρουσιάστηκε κάποιο σφάλμα.",
      );
    } finally {
      setSavingEdit(false);
    }
  }

  async function toggleCard(card: NfcCard) {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
  
      if (!session) {
        window.location.hash = "/login";
        return;
      }
  
      const response = await fetch(
        `/api/cards?card_id=${encodeURIComponent(
          card.id,
        )}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization:
              `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            is_active: !card.is_active,
          }),
        },
      );
  
      const responseText = await response.text();
  
      const result = responseText
        ? JSON.parse(responseText)
        : {};
  
      if (!response.ok || !result.card) {
        throw new Error(
          result.error ||
            "Απέτυχε η αλλαγή κατάστασης.",
        );
      }
  
      onCardUpdated({
        ...card,
        ...result.card,
      });
    } catch (error) {
      console.error(
        "Toggle card failed:",
        error,
      );
  
      window.alert(
        error instanceof Error
          ? error.message
          : "Απέτυχε η αλλαγή κατάστασης.",
      );
    }
  }
  
  async function copyTrackingUrl(card: NfcCard) {
    try {
      await navigator.clipboard.writeText(
        card.tracking_url,
      );

      setCopiedCardId(card.id);

      window.setTimeout(() => {
        setCopiedCardId(null);
      }, 2000);
    } catch (error) {
      console.error("Copy failed:", error);
    }
  }

if (loading) {
  return <GlobalLoader />;
}

  if (error) {
    return (
      <section className="rounded-[22px] border border-red-200 bg-red-50 p-8">
        <p className="text-sm font-semibold text-red-700">
          {error}
        </p>
      </section>
    );
  }

    if (analyticsCard) {
      return (
        <div className="space-y-6">
          <div className="w-full space-y-6">
            <div>
              <button
                type="button"
                onClick={() => setAnalyticsCard(null)}
                className="mb-5 inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-[#222]/45 transition hover:text-[#222]"
              >
                ← Πίσω στα τραπέζια
              </button>
    
              <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
                Στατιστικά τραπεζιού
              </p>
    
              <div className="mt-2 flex items-center gap-3">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    analyticsCard.is_active
                      ? "bg-green-500"
                      : "bg-red-500"
                  }`}
                />
    
                <h1 className="text-[32px] font-black tracking-[-0.04em]">
                  {analyticsCard.name}
                </h1>
              </div>

              <div className="mt-6 w-full rounded-[20px] border border-black/10 bg-white p-5 md:p-6">
                <div className="mb-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#222]/35">Ημερολόγιο δραστηριότητας</p>
                    <p className="mt-1 text-[12px] text-[#222]/50">Οι κόκκινες ημερομηνίες έχουν καταγεγραμμένη ενέργεια.</p>
                  </div>
                  {selectedAnalyticsDate && <button type="button" onClick={() => setSelectedAnalyticsDate("")} className="rounded-full bg-[#F3F3F1] px-3 py-2 text-[10px] font-bold text-[#222]/60 hover:text-[#222]">Καθαρισμός επιλογής</button>}
                </div>
                <DayPicker
                  mode="single"
                  month={analyticsCalendarMonth}
                  onMonthChange={setAnalyticsCalendarMonth}
                  selected={selectedAnalyticsDate ? new Date(`${selectedAnalyticsDate}T12:00:00`) : undefined}
                  onSelect={(date) => {
                    if (!date) { setSelectedAnalyticsDate(""); return; }
                    const dateKey = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
                    setSelectedAnalyticsDate(dateKey);
                  }}
                  modifiers={{ hasData: (cardAnalytics?.activity_dates ?? []).map((date: string) => new Date(`${date}T12:00:00`)) }}
                  modifiersStyles={{ hasData: { backgroundColor: "#DC2727", color: "#FFFFFF", borderRadius: "9999px", fontWeight: 800 } }}
                />
              </div>

              <div className="grid w-full grid-cols-3 gap-2 rounded-[18px] bg-[#EDEDEA] p-1.5" role="tablist" aria-label="Δραστηριότητα τραπεζιού">
                {([
                  { id: "menu", label: "Μενού" },
                  { id: "review", label: "Review" },
                  { id: "reservations", label: "Κρατήσεις" },
                ] as const).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={activityTab === item.id}
                    onClick={() => setActivityTab(item.id)}
                    className={`rounded-[13px] px-3 py-3 text-[11px] font-bold transition ${activityTab === item.id ? "bg-[#222] text-white shadow-sm" : "text-[#222]/55 hover:text-[#222]"}`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {activityTab === "menu" && (
                <section className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
                  <article className="rounded-[20px] bg-[#222] p-6 text-white">
                    <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-white/45">Ανοίγματα μενού</p>
                    <p className="mt-6 text-[48px] font-black leading-none"><CountUp value={cardAnalytics?.totals?.menu_opens ?? 0} /></p>
                    <p className="mt-3 text-[11px] text-white/55">Τελευταίες 7 ημέρες</p>
                  </article>
                  <article className="rounded-[20px] border border-black/10 bg-white p-6">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#222]/35">Live feed μενού</p>
                      <span className="rounded-full bg-green-50 px-3 py-1 text-[9px] font-bold uppercase tracking-wider text-green-700">Live</span>
                    </div>
                    <div className="mt-4 space-y-3">
                      {cardAnalyticsLoading ? <p className="text-[12px] text-black/45">Φόρτωση δραστηριότητας…</p> : (cardAnalytics?.live_feed ?? []).filter((event: any) => ["menu_open", "menu_click"].includes(event.event_type)).slice(0, 8).map((event: any, index: number) => (
                        <div key={event.created_at + event.event_type + index} className="flex items-center justify-between gap-4 border-b border-black/5 pb-3 last:border-0 last:pb-0">
                          <span className="text-[12px] font-semibold">{event.event_type === "menu_click" ? "Κλικ στο μενού" : "Άνοιγμα μενού"}</span>
                          <time className="shrink-0 text-[10px] text-black/40">{new Intl.DateTimeFormat("el-GR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Athens" }).format(new Date(event.created_at))}</time>
                        </div>
                      ))}
                      {!cardAnalyticsLoading && !(cardAnalytics?.live_feed ?? []).some((event: any) => ["menu_open", "menu_click"].includes(event.event_type)) && <p className="text-[12px] text-black/40">Δεν υπάρχει ακόμη δραστηριότητα μενού για αυτό το τραπέζι.</p>}
                    </div>
                  </article>
                </section>
              )}

              {activityTab === "review" && (
                <section className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
                  <article className="rounded-[20px] bg-[#222] p-6 text-white">
                    <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-white/45">Κλικ για κριτική</p>
                    <p className="mt-6 text-[48px] font-black leading-none"><CountUp value={cardAnalytics?.totals?.review_clicks ?? 0} /></p>
                    <p className="mt-3 text-[11px] text-white/55">Τελευταίες 7 ημέρες</p>
                  </article>
                  <article className="rounded-[20px] border border-black/10 bg-white p-6">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#222]/35">Live feed αξιολογήσεων</p>
                      <span className="rounded-full bg-green-50 px-3 py-1 text-[9px] font-bold uppercase tracking-wider text-green-700">Live</span>
                    </div>
                    <div className="mt-4 space-y-3">
                      {cardAnalyticsLoading ? <p className="text-[12px] text-black/45">Φόρτωση δραστηριότητας…</p> : (cardAnalytics?.live_feed ?? []).filter((event: any) => ["review_open", "review_click"].includes(event.event_type)).slice(0, 8).map((event: any, index: number) => (
                        <div key={event.created_at + event.event_type + index} className="flex items-center justify-between gap-4 border-b border-black/5 pb-3 last:border-0 last:pb-0">
                          <span className="text-[12px] font-semibold">{event.event_type === "review_click" ? "Κλικ για κριτική" : "Άνοιγμα αξιολόγησης"}</span>
                          <time className="shrink-0 text-[10px] text-black/40">{new Intl.DateTimeFormat("el-GR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Athens" }).format(new Date(event.created_at))}</time>
                        </div>
                      ))}
                      {!cardAnalyticsLoading && !(cardAnalytics?.live_feed ?? []).some((event: any) => ["review_open", "review_click"].includes(event.event_type)) && <p className="text-[12px] text-black/40">Δεν υπάρχει ακόμη δραστηριότητα αξιολογήσεων για αυτό το τραπέζι.</p>}
                    </div>
                  </article>
                </section>
              )}

              {activityTab === "reservations" && (
                <section className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
                  <article className="rounded-[20px] bg-[#222] p-6 text-white">
                    <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-white/45">Κρατήσεις τραπεζιού</p>
                    <p className="mt-6 text-[48px] font-black leading-none"><CountUp value={reservationRows.length} /></p>
                    <p className="mt-3 text-[11px] text-white/55">Καταχωρισμένες κρατήσεις</p>
                  </article>
                  <article className="rounded-[20px] border border-black/10 bg-white p-6">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#222]/35">Live feed κρατήσεων</p>
                      <span className="rounded-full bg-green-50 px-3 py-1 text-[9px] font-bold uppercase tracking-wider text-green-700">Live</span>
                    </div>
                    <div className="mt-4 space-y-3">
                      {reservationLoading && <p className="text-[12px] text-black/45">Φόρτωση κρατήσεων…</p>}
                      {reservationError && <p className="rounded-xl bg-red-50 px-3 py-2 text-[11px] font-semibold text-red-700">{reservationError}</p>}
                      {!reservationLoading && !reservationError && reservationTableFound === false && <p className="text-[12px] text-black/40">Αυτό το τραπέζι δεν έχει συνδεθεί με την Κάτοψη.</p>}
                      {!reservationLoading && !reservationError && reservationTableFound === true && reservationRows.length === 0 && <p className="text-[12px] text-black/40">Δεν υπάρχουν ακόμη κρατήσεις για αυτό το τραπέζι.</p>}
                      {reservationRows.map((reservation) => (
                        <div key={reservation.id} className="flex items-center justify-between gap-4 border-b border-black/5 pb-3 last:border-0 last:pb-0">
                          <div className="min-w-0">
                            <p className="truncate text-[12px] font-semibold">{reservation.customer_name} · {reservation.party_size} άτομα</p>
                            <p className="mt-1 text-[10px] text-black/40">{({ pending: "Σε αναμονή", confirmed: "Επιβεβαιωμένη", seated: "Καθισμένοι", completed: "Ολοκληρώθηκε", cancelled: "Ακυρώθηκε", no_show: "Δεν εμφανίστηκαν", waitlist: "Αναμονή" } as Record<string, string>)[reservation.status] ?? reservation.status}</p>
                          </div>
                          <time className="shrink-0 text-[10px] text-black/40">{new Intl.DateTimeFormat("el-GR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Athens" }).format(new Date(reservation.starts_at))}</time>
                        </div>
                      ))}
                    </div>
                  </article>
                </section>
              )}

              <section className="mt-4 rounded-[20px] border border-black/10 bg-white p-6 md:p-8">
                <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#222]/35">Τελευταία χρήση NFC</p>
                <p className="mt-4 text-[18px] font-black">
                  {analyticsCard.analytics?.last_used_at
                    ? new Intl.DateTimeFormat("el-GR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Athens" }).format(new Date(analyticsCard.analytics.last_used_at))
                    : "Δεν υπάρχει ακόμη δραστηριότητα"}
                </p>
              </section>
            </div>
          </div>
        </div>
      );
    }
  
  if (cards.length === 0) {
    return (
      <div className="space-y-6">
        <section className="rounded-[22px] border border-black/10 bg-white px-6 py-16 text-center">
          <p className="text-[42px]">⌁</p>
          <h2 className="mt-5 text-[28px] font-black tracking-[-0.04em]">Δεν υπάρχουν ακόμη τραπέζια</h2>
          <p className="mx-auto mt-4 max-w-lg text-[13px] leading-relaxed text-[#222]/45">
            Η προσθήκη τραπεζιού γίνεται από την Κάτοψη. Όσα τραπέζια δημιουργούνται εκεί εμφανίζονται εδώ για διαχείριση NFC και QR.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">

      <Reveal>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
            NFC Management
          </p>
      
          <h1 className="mt-2 text-[32px] font-black tracking-[-0.04em]">
            Τραπέζια
          </h1>

          <p className="mt-1 text-sm text-black/60">
            Διαχειρίσου τα τραπέζια, τις κάρτες NFC και τα QR τους.
          </p>

          {typeof document !== "undefined" && createPortal(
                <>
                  <div
                    onClick={() => setDrawerOpen(false)}
                    className={`fixed inset-0 z-[99998] bg-black/40 transition-opacity duration-300 ${
                      drawerOpen
                        ? "pointer-events-auto opacity-100"
                        : "pointer-events-none opacity-0"
                    }`}
                  />
              
                  <aside
                    className={`fixed right-0 top-0 z-[99999] h-screen w-full max-w-[420px] overflow-y-auto bg-white shadow-2xl transition-transform duration-300 ease-out ${
                      drawerOpen
                        ? "translate-x-0"
                        : "translate-x-full"
                    }`}
                  >
                    <div className="p-6">
                      <div className="flex items-center justify-between border-b border-black/10 pb-4">
                        <h2 className="text-xl font-bold">
                          {selectedCard?.name ?? "Τραπέζι"}
                        </h2>
              
                        <button
                          type="button"
                          onClick={() => setDrawerOpen(false)}
                          className="grid h-10 w-10 place-items-center rounded-full border border-black/10 transition hover:bg-black/5"
                          aria-label="Κλείσιμο"
                        >
                          <TableClose size={18} aria-hidden="true" />
                        </button>
                      </div>
              
                      <div className="mt-6 flex flex-col gap-3">
              
                        <button
                          type="button"
                          onClick={() => {
                            if (!selectedCard) return;
                        
                            setEditingCard(selectedCard);
                            setEditingName(selectedCard.name);
                            setEditError(null);
                            setDrawerOpen(false);
                          }}
                          className="flex items-center gap-3 rounded-xl border border-black/10 p-4 text-left transition hover:border-[#222] hover:bg-[#F6F6F4]"
                        >
                          <TablePencil size={18} aria-hidden="true" /> Μετονομασία
                        </button>
              
                        <button
                          type="button"
                          onClick={() => {
                            if (!selectedCard) return;
                            void copyTrackingUrl(selectedCard);
                          }}
                          className="flex items-center gap-3 rounded-xl border border-black/10 p-4 text-left transition hover:border-[#222] hover:bg-[#F6F6F4]"
                        >
                          {selectedCard && copiedCardId === selectedCard.id
                            ? <><TableCheck size={18} aria-hidden="true" /> Αντιγράφηκε</>
                            : <><TableCopy size={18} aria-hidden="true" /> Αντιγραφή URL</>}
                        </button>

                        {drawerOpen && selectedCard && (
                          <TableQrCode key={selectedCard.id} card={selectedCard} />
                        )}
              
                        <button
                          type="button"
                          onClick={() => {
                            if (!selectedCard) return;
                        
                            void toggleCard(selectedCard);
                            setDrawerOpen(false);
                          }}
                          className="flex items-center gap-3 rounded-xl border border-black/10 p-4 text-left transition hover:border-[#222] hover:bg-[#F6F6F4]"
                        >
                          {selectedCard?.is_active
                            ? <><TableEyeOff size={18} aria-hidden="true" /> Απενεργοποίηση</>
                            : <><TableEye size={18} aria-hidden="true" /> Ενεργοποίηση</>}
                        </button>
              
                      <button
                        type="button"
                        onClick={() => {
                          if (!selectedCard) return;
                      
                          void deleteCard(selectedCard.id);
                        }}
                        disabled={deletingCardId !== null}
                        className="flex items-center gap-3 rounded-xl border border-red-200 p-4 text-left text-red-500 transition hover:bg-red-50 disabled:opacity-50"
                      >
                        <TableTrash size={18} aria-hidden="true" />
                        {deletingCardId ? "Διαγραφή…" : "Διαγραφή"}
                      </button>
                      </div>
                    </div>
                  </aside>
                </>,
                document.body,
              )}
        </div>
      
        
        </div>
      </Reveal>

      {editingCard &&
        createPortal(
          <div className="fixed inset-0 z-[300] grid place-items-center bg-black/55 p-5 backdrop-blur-sm">
            <section className="w-full max-w-[460px] rounded-[24px] bg-white p-7 shadow-2xl md:p-9">
              <div className="flex items-start justify-between gap-5">
                <div>
                  <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
                    Επεξεργασία κάρτας
                  </p>
      
                  <h2 className="mt-3 text-[30px] font-black tracking-[-0.04em]">
                    Αλλαγή ονόματος
                  </h2>
                </div>
      
                <button
                  type="button"
                  onClick={() => {
                    if (!savingEdit) {
                      setEditingCard(null);
                      setEditingName("");
                      setEditError(null);
                    }
                  }}
                  className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-full bg-[#F4F4F2] text-lg font-bold"
                  aria-label="Κλείσιμο"
                >
                  ×
                </button>
              </div>
      
              <form
                onSubmit={updateCardName}
                className="mt-8"
              >
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#222]/45">
                    Όνομα τραπεζιού
                  </span>
      
                  <input
                    type="text"
                    value={editingName}
                    onChange={(event) =>
                      setEditingName(event.target.value)
                    }
                    autoFocus
                    disabled={savingEdit}
                    className="mt-3 w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-4 text-[14px] font-semibold outline-none transition focus:border-[#222]/35 disabled:opacity-60"
                  />
                </label>
      
                {editError && (
                  <p className="mt-4 rounded-[12px] bg-red-50 px-4 py-3 text-[12px] font-semibold text-red-700">
                    {editError}
                  </p>
                )}
      
                <div className="mt-7 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={savingEdit}
                    onClick={() => {
                      setEditingCard(null);
                      setEditingName("");
                      setEditError(null);
                    }}
                    className="rounded-full border border-black/10 px-5 py-4 text-[10px] font-bold uppercase tracking-[0.15em] text-[#222] transition hover:border-[#222]"
                  >
                    Ακύρωση
                  </button>
      
                  <button
                    type="submit"
                    disabled={
                      savingEdit ||
                      !editingName.trim()
                    }
                    className="rounded-full bg-[#222] px-5 py-4 text-[10px] font-bold uppercase tracking-[0.15em] text-white transition hover:bg-[#DC2727] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {savingEdit
                      ? "Αποθήκευση..."
                      : "Αποθήκευση"}
                  </button>
                </div>
              </form>
            </section>
          </div>,
          document.body,
        )}
      <Reveal delay={100}>
        <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <article className="rounded-[20px] bg-[#222] p-6 text-white">
          <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-white/40">
            Σύνολο καρτών
          </p>

          <p className="mt-8 text-[48px] font-black leading-none">
            <CountUp value={cards.length} />
          </p>
        </article>

        <article className="rounded-[20px] border border-black/10 bg-white p-6">
          <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#222]/35">
            Ενεργές
          </p>

          <p className="mt-8 text-[48px] font-black leading-none">
            <CountUp value={cards.filter((card) => card.is_active).length} />
          </p>
        </article>

        <article className="rounded-[20px] border border-black/10 bg-white p-6">
          <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#222]/35">
            Ανενεργές
          </p>

          <p className="mt-8 text-[48px] font-black leading-none">
            <CountUp value={cards.filter((card) => !card.is_active).length} />
          </p>
        </article>
        </section>
      </Reveal>
      
  <DndContext
    collisionDetection={closestCenter}
    onDragEnd={handleDragEnd}
  >
    <SortableContext
      items={orderedCards.map((card) => card.id)}
      strategy={verticalListSortingStrategy}
    >
      <section className="space-y-4">
      {orderedCards.map((card, index) => (
        <SortableCard
          key={card.id}
          card={card}
        >
          <Reveal
            delay={Math.min(index * 80, 320)}
          >
        <article
          onClick={() => {
            setActivityTab("menu");
            setAnalyticsCard(card);
          }}
            className="cursor-pointer rounded-[18px] border border-black/10 bg-white px-6 py-5 pr-32 transition hover:border-black/25 hover:shadow-sm"
          >
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span
                  className={`h-2.5 w-2.5 flex-shrink-0 rounded-full ${
                    card.is_active
                      ? "bg-green-500"
                      : "bg-red-500"
                  }`}
                  aria-label={
                    card.is_active
                      ? "Ενεργό τραπέζι"
                      : "Ανενεργό τραπέζι"
                  }
                />
          
                <h2 className="text-[20px] font-black tracking-[-0.03em] text-[#222]">
                  {card.name}
                </h2>
              </div>
          
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
          
                  setSelectedCard(card);
                  setDrawerOpen(true);
                }}
                className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-full border border-black/10 text-[16px] transition hover:bg-[#222] hover:text-white"
                aria-label={`Ρυθμίσεις ${card.name}`}
              >
                ⚙️
              </button>
            </div>
          </article>
        </Reveal>
       </SortableCard>
     ))}
    </section>
   </SortableContext>
  </DndContext>


      
    </div>
  );
}

function DashboardTabPlaceholder({
  tab,
  analytics,
}: {
  tab: Exclude<DashboardTab, "overview">;
  analytics: AnalyticsResponse | null;
}) {
  const content: Record<
    Exclude<DashboardTab, "overview">,
    { eyebrow: string; title: string; description: string }
  > = {
    analytics: {
      eyebrow: "Στατιστικά",
      title: "Αναλυτικά δεδομένα",
      description:
        "Εδώ θα μπουν φίλτρα ημερομηνιών, σύγκριση NFC με QR, ώρες αιχμής και αναλυτικά conversion rates.",
    },
    reviews: {
      eyebrow: "Αξιολογήσεις",
      title: "Review performance",
      description:
        "Εδώ θα εμφανίζονται τα review clicks, το review rate και οι ευκαιρίες βελτίωσης.",
    },
    menu: {
      eyebrow: "Μενού",
      title: "Απόδοση ψηφιακού μενού",
      description:
        "Εδώ θα εμφανίζονται τα ανοίγματα μενού, οι δημοφιλείς κατηγορίες και η δραστηριότητα του menu.",
    },
    nfc: {
      eyebrow: "NFC κάρτες",
      title: "Διαχείριση καρτών",
      description:
        "Εδώ θα προστεθούν οι κάρτες, η κατάστασή τους και τα taps ανά κάρτα ή τοποθεσία.",
    },
    orders: {eyebrow:"Hotel", title:"Παραγγελίες",description:"Room service"},
    appointments: {
      eyebrow: "Ραντεβού",
      title: "Ημερολόγιο ραντεβού",
      description:
        "Το booking module του Zisto θα συγκεντρώνει διαθεσιμότητα, ραντεβού, πελάτες και υπενθυμίσεις σε ένα live ημερολόγιο.",
    },
    table_map: {
      eyebrow: "Τραπέζια",
      title: "Κάτοψη τραπεζιών",
      description:
        "Η κάτοψη θα συνδεθεί με τα πραγματικά τραπέζια της επιχείρησης σε επόμενο βήμα.",
    },
    reservation_stats: {
      eyebrow: "Κρατήσεις",
      title: "Στατιστικά κρατήσεων",
      description:
        "Τα στατιστικά θα εμφανιστούν όταν συνδεθεί το ημερολόγιο με πραγματικά δεδομένα κρατήσεων.",
    },
    reservation_calendar: {
      eyebrow: "Κρατήσεις",
      title: "Ημερολόγιο",
      description:
        "Η εβδομαδιαία προβολή θα συνδεθεί με τις πραγματικές κρατήσεις πριν χρησιμοποιηθεί λειτουργικά.",
    },
    business_center: {
      eyebrow: "Business Center",
      title: "Ρυθμίσεις επιχείρησης",
      description:
        "Διαχείριση προφίλ, λογαριασμού και συνδρομής Zisto.",
    },
  };

  const selected = content[tab];

  return (
    <section className="rounded-[24px] border border-black/10 bg-white p-8 md:p-12">
      <p className="text-[10px] font-bold uppercase tracking-[0.26em] text-[#DC2727]">
        {selected.eyebrow}
      </p>

      <h1 className="mt-5 max-w-[14ch] text-[11vw] font-black leading-[0.9] tracking-[-0.05em] sm:text-[7vw] lg:text-[4.8vw]">
        {selected.title}
      </h1>

      <p className="mt-7 max-w-2xl text-[15px] leading-relaxed text-[#222]/55">
        {selected.description}
      </p>

      <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-[16px] bg-[#F6F6F4] p-5">
          <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
            Επισκέψεις μήνα
          </p>
          <p className="mt-3 text-[34px] font-black">
            <CountUp value={analytics?.totals.page_views_month ?? 0} />
          </p>
        </div>

        <div className="rounded-[16px] bg-[#F6F6F4] p-5">
          <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
            Ανοίγματα μενού σήμερα
          </p>
          <p className="mt-3 text-[34px] font-black">
            <CountUp value={analytics?.totals.menu_opens_today ?? 0} />
          </p>
        </div>

        <div className="rounded-[16px] bg-[#F6F6F4] p-5">
          <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
            Κλικ για κριτική σήμερα
          </p>
          <p className="mt-3 text-[34px] font-black">
            <CountUp value={analytics?.totals.review_clicks_today ?? 0} />
          </p>
        </div>
      </div>

      <div className="mt-10 inline-flex rounded-full bg-[#222] px-5 py-3 text-[10px] font-bold uppercase tracking-[0.18em] text-white">
        Η πλήρης ενότητα έρχεται στο επόμενο στάδιο
      </div>
    </section>
  );
}

function PendingApproval({
  email,
  onSignOut,
}: {
  email: string;
  onSignOut: () => Promise<void>;
}) {
  return (
    <section className="relative overflow-hidden rounded-[24px] border border-black/10 bg-white p-8 md:p-12">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#DC2727]/10 blur-3xl"
      />

      <div className="relative max-w-3xl">
        <p className="text-[10px] font-bold uppercase tracking-[0.26em] text-[#DC2727]">
          Account review
        </p>

        <h1 className="mt-5 text-[11vw] font-black leading-[0.88] tracking-[-0.055em] sm:text-[7vw] lg:text-[5.4vw]">
          Ο λογαριασμός σου δημιουργήθηκε.
        </h1>

        <p className="mt-7 max-w-2xl text-[15px] leading-relaxed text-[#222]/55">
          Το αίτημα για το <strong className="text-[#222]">Zisto dashboard</strong>{" "}
          περιμένει έγκριση και σύνδεση με την επιχείρησή σου. Μόλις εγκριθεί,
          θα εμφανιστούν αυτόματα τα πραγματικά στατιστικά.
        </p>

        <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-3">
          {[
            ["01", "Εγγραφή", "Ο λογαριασμός δημιουργήθηκε."],
            ["02", "Έγκριση Zisto", "Συνδέουμε τον χρήστη με την επιχείρηση."],
            ["03", "Live analytics", "Ξεκλειδώνουν τα πραγματικά δεδομένα."],
          ].map(([number, title, body], index) => (
            <div
              key={number}
              className={`rounded-[18px] border p-5 ${
                index === 0
                  ? "border-green-200 bg-green-50"
                  : index === 1
                    ? "border-[#DC2727]/25 bg-[#DC2727]/5"
                    : "border-black/8 bg-[#F6F6F4]"
              }`}
            >
              <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#222]/35">
                {number}
              </p>
              <p className="mt-4 text-[16px] font-black">{title}</p>
              <p className="mt-2 text-[12px] leading-relaxed text-[#222]/45">
                {body}
              </p>
            </div>
          ))}
        </div>

        <p className="mt-8 text-[11px] text-[#222]/40">
          Συνδεδεμένο email: <strong>{email}</strong>
        </p>

        <button
          type="button"
          onClick={onSignOut}
          className="mt-8 rounded-full bg-[#222] px-6 py-4 text-[10px] font-bold uppercase tracking-[0.18em] text-white transition hover:bg-[#DC2727]"
        >
          Αποσύνδεση
        </button>
      </div>
    </section>
  );
}

function DashboardTutorial({
  step,
  onNext,
  onBack,
  onSkip,
}: {
  step: number;
  onNext: () => void | Promise<void>;
  onBack: () => void;
  onSkip: () => void | Promise<void>;
}) {
  const steps = [
    {
      eyebrow: "Βήμα 1 από 3",
      title: "Καλωσήρθες στο δικό σου Zisto.",
      body: "Το dashboard σου είναι προσαρμοσμένο στις λειτουργίες που χρειάζεται πραγματικά η επιχείρησή σου.",
    },
    {
      eyebrow: "Βήμα 2 από 3",
      title: "Μόνο ό,τι χρειάζεσαι.",
      body: "Στο αριστερό menu θα βλέπεις μόνο τα modules που έχουν ενεργοποιηθεί για την επιχείρησή σου.",
    },
    {
      eyebrow: "Βήμα 3 από 3",
      title: "Το Zisto μεγαλώνει μαζί σου.",
      body: "Νέα modules μπορούν να ενεργοποιηθούν αργότερα χωρίς να αλλάξει ο λογαριασμός ή το Smart Link σου.",
    },
  ];

  const current = steps[step];

  return (
    <div className="fixed inset-0 z-[200] grid place-items-center bg-black/55 p-5 backdrop-blur-sm">
      <section className="w-full max-w-[620px] overflow-hidden rounded-[24px] bg-white shadow-2xl">
        <div className="h-2 bg-[#DC2727]">
          <div
            className="h-full bg-[#222] transition-all duration-500"
            style={{ width: `${((step + 1) / steps.length) * 100}%` }}
          />
        </div>

        <div className="p-8 md:p-12">
          <p className="text-[10px] font-bold uppercase tracking-[0.26em] text-[#DC2727]">
            {current.eyebrow}
          </p>

          <h2 className="mt-5 text-[40px] font-black leading-[0.9] tracking-[-0.045em] md:text-[58px]">
            {current.title}
          </h2>

          <p className="mt-7 text-[15px] leading-relaxed text-[#222]/55">
            {current.body}
          </p>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-4">
            <button
              type="button"
              onClick={onSkip}
              className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#222]/40 hover:text-[#222]"
            >
              Παράλειψη
            </button>

            <div className="flex gap-3">
              {step > 0 && (
                <button
                  type="button"
                  onClick={onBack}
                  className="rounded-full border border-black/10 px-5 py-3 text-[10px] font-bold uppercase tracking-[0.16em]"
                >
                  Πίσω
                </button>
              )}

              <button
                type="button"
                onClick={onNext}
                className="rounded-full bg-[#222] px-6 py-3 text-[10px] font-bold uppercase tracking-[0.16em] text-white hover:bg-[#DC2727]"
              >
                {step === steps.length - 1 ? "Ολοκλήρωση" : "Επόμενο"}
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

type DashboardModule =
  | "analytics"
  | "reviews"
  | "menu"
  | "nfc"
  | "appointments" | "orders";

type DashboardTab =
  | "overview"
  | DashboardModule
  | "business_center"
  | "menu_management"
  | "table_map"
  | "reservation_stats"
  | "reservation_calendar";

const DASHBOARD_NAV_ITEMS: {
  id: DashboardTab;
  icon: string;
  label: string;
  system?: boolean;
}[] = [
  { id: "analytics", icon: "↗", label: "Στατιστικά" },
  { id: "reviews", icon: "★", label: "Αξιολογήσεις" },
  { id: "menu", icon: "☰", label: "Μενού" },
  { id: "nfc", icon: "⌁", label: "NFC κάρτες" },
  { id: "appointments", icon: "◷", label: "Ραντεβού" },
  { id: "orders", icon: "≡", label: "Παραγγελίες" },
];

function DashboardPage({
  businessId,
}: {
  businessId?: string | null;
}) {
  const [cards, setCards] = useState<NfcCard[]>([]);
  const deletedCardIds = useRef(new Set<string>());
  const [cardsLoading, setCardsLoading] = useState(true);
  const [cardsError, setCardsError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [menuExpanded,setMenuExpanded] = useState(false);
  const [tablesExpanded, setTablesExpanded] = useState(false);
  const [reservationsExpanded, setReservationsExpanded] = useState(false);
  const [activeTab, setActiveTab] =
    useState<DashboardTab>(() => {
      if (typeof window === "undefined") {
        return "analytics";
      }

      const rawHash =
        window.location.hash.replace(/^#/, "");
      const [, search = ""] =
        rawHash.split("?");
      const settings =
        new URLSearchParams(search).get(
          "settings",
        );

      return settings === "subscription"
        ? "business_center"
        : "analytics";
    });
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [userEmail, setUserEmail] = useState("");
  const [awaitingApproval, setAwaitingApproval] = useState(false);
  const [subscriptionSuspended, setSubscriptionSuspended] = useState(false);
  const [
    subscriptionBlockReason,
    setSubscriptionBlockReason,
  ] = useState<
    "cancelled" | "payment" | null
  >(null);
  const [
    reactivatingSubscription,
    setReactivatingSubscription,
  ] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [tutorialStep, setTutorialStep] = useState(0);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [
    billingSetup,
    setBillingSetup,
  ] = useState<BillingSetupPayload | null>(null);
  const [
    openingInitialCheckout,
    setOpeningInitialCheckout,
  ] = useState(false);
  const [
    initialBillingProfile,
    setInitialBillingProfile,
  ] = useState({
    customer_type: "business",
    legal_name: "",
    trade_name: "",
    tax_id: "",
    tax_country: "GR",
    tax_office: "",
    activity: "",
    invoice_email: "",
    address_line1: "",
    address_line2: "",
    city: "",
    region: "",
    postal_code: "",
    country_code: "GR",
  });
  const [
    loadingInitialBillingProfile,
    setLoadingInitialBillingProfile,
  ] = useState(false);

  useEffect(() => {
    let active = true;
    let stopRefresh: (() => void) | undefined;

    async function loadProtectedDashboard() {
      let {
        data: { session },
      } = await supabase.auth.getSession();

      if (!active) return;
      if (!session) {
        window.location.hash = "/login";
        return;
      }

      let accessToken = session.access_token;
      const sessionUserId = session.user.id;

      if (active) {
        setUserEmail(session.user.email ?? "");
      }

      async function loadCards(background = false, signal?: AbortSignal) {
        try {
          if (!background) setCardsLoading(true);
          setCardsError(null);
      
          const query = businessId
            ? `?business_id=${encodeURIComponent(businessId)}`
            : "";
      
          const response = await fetch(`/api/cards${query}`, {
            method: "GET",
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
            cache: "no-store",
            signal,
          });
      
          const responseText = await response.text();
          
          let result: CardsResponse | { error?: string };
          
          try {
            result = JSON.parse(responseText);
          } catch {
            throw new Error(
              responseText ||
                `Το Cards API απέτυχε με status ${response.status}`,
            );
          }
      
          if (!response.ok) {
            throw new Error(
              "error" in result && result.error
                ? result.error
                : "Δεν ήταν δυνατή η φόρτωση των καρτών.",
            );
          }
      
          if (active && !signal?.aborted) {
            setCards(((result as CardsResponse).cards ?? []).filter(card => !deletedCardIds.current.has(card.id)));
          }
        } catch (error) {
          if (signal?.aborted) return;
          console.error("Cards loading failed:", error);
      
          if (active && !signal?.aborted && !background) {
            setCardsError(
              error instanceof Error
                ? error.message
                : "Δεν ήταν δυνατή η φόρτωση των καρτών.",
            );
          }
        } finally {
          if (active && !signal?.aborted) {
            setCardsLoading(false);
          }
        }
      }

      async function confirmStripeCheckoutIfNeeded() {
        if (!businessId) {
          return;
        }

        const rawHash =
          window.location.hash.replace(/^#/, "");
        const [, search = ""] =
          rawHash.split("?");
        const params =
          new URLSearchParams(search);

        if (
          params.get("billing") !==
            "success"
        ) {
          return;
        }

        const checkoutSessionId =
          params.get("session_id");

        if (!checkoutSessionId) {
          return;
        }

        const response = await fetch(
          `/api/analytics?business_id=${encodeURIComponent(
            businessId,
          )}&view=subscription`,
          {
            method: "PATCH",
            headers: {
              "Content-Type":
                "application/json",
              Authorization:
                `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
              action:
                "confirm_checkout",
              session_id:
                checkoutSessionId,
            }),
          },
        );

        const result =
          await response.json();

        if (!response.ok) {
          throw new Error(
            result.error ||
              "Δεν ήταν δυνατή η επιβεβαίωση της πληρωμής.",
          );
        }

        window.location.hash =
          `/dashboard?business=${encodeURIComponent(
            businessId,
          )}`;
      }

      async function loadAnalytics(background = false, signal?: AbortSignal) {
        try {
          if (!background) setAnalyticsLoading(true);
          setAnalyticsError(null);

          const data = await fetchAnalytics(
            accessToken,
            businessId,
            signal,
          );

          if (active && !signal?.aborted) {
            setAnalytics(data);
            setBillingSetup(null);
            setAwaitingApproval(false);
            setSubscriptionSuspended(false);
            setSubscriptionBlockReason(null);

            const tutorialKey = `zisto_tutorial_${sessionUserId}`;

            if (!background && !window.localStorage.getItem(tutorialKey)) {
              setShowTutorial(true);
              setTutorialStep(0);
            }
          }
        } catch (error) {
          if (signal?.aborted) return;
          console.error(error);

          if (active && !signal?.aborted) {
            if (
              error instanceof AnalyticsRequestError &&
              error.status === 403
            ) {
              setAwaitingApproval(true);
              setSubscriptionSuspended(false);
              setSubscriptionBlockReason(null);
              setAnalyticsError(null);
            } else if (
              error instanceof AnalyticsRequestError &&
              error.status === 402 &&
              (error.message ===
                "subscription_setup_required" ||
                error.message ===
                  "subscription_pending_owner_activation") &&
              error.payload
            ) {
              setBillingSetup(
                error.payload as unknown as BillingSetupPayload,
              );
              setSubscriptionSuspended(false);
              setSubscriptionBlockReason(null);
              setAwaitingApproval(false);
              setAnalyticsError(null);
            } else if (
              error instanceof AnalyticsRequestError &&
              error.status === 402
            ) {
              setBillingSetup(null);
              setSubscriptionSuspended(true);
              setSubscriptionBlockReason(
                error.message ===
                  "subscription_cancelled"
                  ? "cancelled"
                  : "payment",
              );
              setAwaitingApproval(false);
              setAnalyticsError(null);
            } else if (!background) {
              setSubscriptionSuspended(false);
              setSubscriptionBlockReason(null);
              setAnalyticsError("Δεν ήταν δυνατή η φόρτωση των στατιστικών.");
            }
          }
        } finally {
          if (active && !signal?.aborted) {
            setAnalyticsLoading(false);
          }
        }
      }

      try {
        await confirmStripeCheckoutIfNeeded();
      } catch (error) {
        console.error(
          "Stripe checkout confirmation failed:",
          error,
        );

        if (active) {
          setAnalyticsError(
            error instanceof Error
              ? error.message
              : "Δεν ήταν δυνατή η επιβεβαίωση της πληρωμής.",
          );
        }
      }

      if (!active) return;
      stopRefresh = startLiveRefresh(async ({ initial, signal }: { initial: boolean; signal: AbortSignal }) => {
        const { data: { session: freshSession } } = await supabase.auth.getSession();
        if (!active || signal.aborted) return;
        if (!freshSession) {
          window.location.hash = "/login";
          return;
        }
        accessToken = freshSession.access_token;
        await Promise.all([loadAnalytics(!initial, signal), loadCards(!initial, signal)]);
      });
    }

    loadProtectedDashboard();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        window.location.hash = "/login";
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();

      stopRefresh?.();
    };
  }, [businessId]);

  useEffect(() => {
    if (
      !billingSetup ||
      billingSetup.membership_role !== "owner"
    ) {
      return;
    }

    let cancelled = false;

    async function loadInitialBillingProfile() {
      try {
        setLoadingInitialBillingProfile(true);

        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!session) {
          window.location.hash = "/login";
          return;
        }

        const response = await fetch(
          `/api/analytics?business_id=${encodeURIComponent(
            billingSetup.business.id,
          )}&view=billing-profile`,
          {
            headers: {
              Authorization:
                `Bearer ${session.access_token}`,
            },
            cache: "no-store",
          },
        );

        const result = await response.json();

        if (!response.ok) {
          throw new Error(
            result.error ||
              "Δεν ήταν δυνατή η φόρτωση των στοιχείων τιμολόγησης.",
          );
        }

        if (!cancelled) {
          const profile =
            result.billing_profile ?? {};

          setInitialBillingProfile({
            customer_type:
              profile.customer_type ??
              "business",
            legal_name:
              profile.legal_name ?? "",
            trade_name:
              profile.trade_name ??
              billingSetup.business.name ??
              "",
            tax_id:
              profile.tax_id ?? "",
            tax_country:
              profile.tax_country ?? "GR",
            tax_office:
              profile.tax_office ?? "",
            activity:
              profile.activity ?? "",
            invoice_email:
              profile.invoice_email ||
              session.user.email ||
              "",
            address_line1:
              profile.address_line1 ?? "",
            address_line2:
              profile.address_line2 ?? "",
            city:
              profile.city ?? "",
            region:
              profile.region ?? "",
            postal_code:
              profile.postal_code ?? "",
            country_code:
              profile.country_code ?? "GR",
          });
        }
      } catch (error) {
        if (!cancelled) {
          setAnalyticsError(
            error instanceof Error
              ? error.message
              : "Δεν ήταν δυνατή η φόρτωση των στοιχείων τιμολόγησης.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingInitialBillingProfile(false);
        }
      }
    }

    void loadInitialBillingProfile();

    return () => {
      cancelled = true;
    };
  }, [
    billingSetup?.business.id,
    billingSetup?.membership_role,
  ]);

  const dashboardMetrics = analytics
    ? [
        {
          label: "Επισκέψεις μήνα",
          value: numberFormatter.format(analytics.totals.page_views_month),
          change: "Live",
          note: `${numberFormatter.format(analytics.totals.unique_visitors_month)} μοναδικοί επισκέπτες`,
        },
        {
          label: "Ανοίγματα μενού σήμερα",
          value: numberFormatter.format(analytics.totals.menu_opens_today),
          change: "Live",
          note: `${percentFormatter.format(analytics.totals.menu_conversion_rate)}% των σημερινών επισκέψεων`,
        },
        {
          label: "Κλικ για κριτική σήμερα",
          value: numberFormatter.format(analytics.totals.review_clicks_today),
          change: "Live",
          note: `${percentFormatter.format(analytics.totals.review_conversion_rate)}% των σημερινών επισκέψεων`,
        },
        {
          label: "Μοναδικοί σήμερα",
          value: numberFormatter.format(analytics.totals.unique_visitors_today),
          change: "Live",
          note: `${numberFormatter.format(analytics.totals.page_views_today)} συνολικές επισκέψεις σήμερα`,
        },
      ]
    : [];

  const sevenDayViews =
    analytics?.daily_activity.reduce(
      (sum, item) => sum + item.page_views,
      0,
    ) ?? 0;

  const sevenDayReviewClicks =
    analytics?.daily_activity.reduce(
      (sum, item) => sum + item.review_clicks,
      0,
    ) ?? 0;

  const reviewOpportunity = Math.max(
    0,
    sevenDayViews - sevenDayReviewClicks,
  );

  const clientDisplayName =
    userEmail.split("@")[0]?.trim() || "Πελάτης";

  const clientInitial =
    clientDisplayName.charAt(0).toLocaleUpperCase("el-GR") || "Z";

  const businessName =
    analytics?.business.name ?? "Η επιχείρησή σου";
  const isFortyTalesFox =
    businessName.trim().toLowerCase().includes("40 tales fox");

  const businessLocation =
    analytics?.business.location_name ?? "Zisto client";

  const [hotelId,setHotelId]=useState<string | null>(null)
  const currentId=analytics?.business_id
  useEffect(()=>{
    if(!currentId)return
    let live=true
    supabase.rpc("hotel_demo",{p:{a:"check",business:currentId}}).then(({data})=>{
      if(live)setHotelId(data===true?currentId:null)
    })
    return ()=>{live=false}
  },[currentId])
  const isHotel=!!currentId&&hotelId===currentId
  const orderView=isHotel&&activeTab==="orders"
  const baseModules: DashboardModule[] =
    analytics?.business.dashboard_modules?.length
      ? analytics.business.dashboard_modules
      : ["analytics", "reviews", "menu", "nfc"];

  const enabledModules: DashboardModule[]=isHotel?[...baseModules,"orders"]:baseModules.filter(m=>m!=="orders");
  const visibleNavItems = DASHBOARD_NAV_ITEMS.filter(
    (item) =>
      (!isFortyTalesFox ||
        (item.id !== "nfc" && item.id !== "appointments")) &&
      (item.system ||
        enabledModules.includes(
          item.id as DashboardModule,
        )),
  );

  useEffect(() => {
    if (!analytics || awaitingApproval) {
      return;
    }

    const customFortyTalesTab =
      isFortyTalesFox &&
      (activeTab === "table_map" ||
        activeTab === "reservation_stats" ||
        activeTab === "reservation_calendar");

    if (
      activeTab !== "business_center" &&
      !customFortyTalesTab &&
      !enabledModules.includes(
        (activeTab === "menu_management" ? "menu" : activeTab) as DashboardModule,
      )
    ) {
      setActiveTab(
        enabledModules[0] ?? "business_center",
      );
    }
  }, [
    analytics,
    awaitingApproval,
    activeTab,
    enabledModules.join("|"),
  ]);

  if (
    analyticsLoading &&
    !analytics &&
    !awaitingApproval &&
    !subscriptionSuspended &&
    !billingSetup
  ) {
    return (
      <GlobalLoader
        fullScreen
        message="Φόρτωση dashboard..."
      />
    );
  }

  async function openInitialSubscriptionCheckout() {
    if (
      !billingSetup ||
      billingSetup.membership_role !== "owner"
    ) {
      return;
    }

    try {
      setOpeningInitialCheckout(true);
      setAnalyticsError(null);

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        window.location.hash = "/login";
        return;
      }

      const requiredBillingFields = [
        initialBillingProfile.legal_name,
        initialBillingProfile.tax_id,
        initialBillingProfile.invoice_email,
        initialBillingProfile.address_line1,
        initialBillingProfile.city,
        initialBillingProfile.postal_code,
      ];

      if (
        requiredBillingFields.some(
          (value) => !value.trim(),
        )
      ) {
        throw new Error(
          "Συμπλήρωσε τα υποχρεωτικά στοιχεία τιμολόγησης πριν συνεχίσεις.",
        );
      }

      const billingResponse = await fetch(
        `/api/analytics?business_id=${encodeURIComponent(
          billingSetup.business.id,
        )}&view=billing-profile`,
        {
          method: "PATCH",
          headers: {
            "Content-Type":
              "application/json",
            Authorization:
              `Bearer ${session.access_token}`,
          },
          body: JSON.stringify(
            initialBillingProfile,
          ),
        },
      );

      const billingResult =
        await billingResponse.json();

      if (!billingResponse.ok) {
        throw new Error(
          billingResult.error ||
            "Δεν ήταν δυνατή η αποθήκευση των στοιχείων τιμολόγησης.",
        );
      }

      const response = await fetch(
        `/api/analytics?business_id=${encodeURIComponent(
          billingSetup.business.id,
        )}&view=subscription`,
        {
          method: "PATCH",
          headers: {
            "Content-Type":
              "application/json",
            Authorization:
              `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            action: "resume_renewal",
          }),
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error ||
            "Δεν ήταν δυνατό να ανοίξει το Stripe Checkout.",
        );
      }

      if (
        typeof result.checkout_url !== "string" ||
        !result.checkout_url
      ) {
        throw new Error(
          "Η Stripe δεν επέστρεψε Checkout URL.",
        );
      }

      window.location.href = result.checkout_url;
    } catch (error) {
      console.error(
        "Initial subscription checkout failed:",
        error,
      );
      setAnalyticsError(
        error instanceof Error
          ? error.message
          : "Δεν ήταν δυνατό να ανοίξει το Stripe Checkout.",
      );
      setOpeningInitialCheckout(false);
    }
  }

  if (billingSetup) {
    const subscription =
      billingSetup.subscription;
    const isOwner =
      billingSetup.membership_role === "owner";
    const totalCents = Math.round(
      subscription.amount_cents *
        (1 + Number(subscription.vat_rate) / 100),
    );

    const moduleLabels: Record<
      DashboardModule,
      string
    > = {
      analytics: "Στατιστικά",
      reviews: "Κριτικές",
      menu: "Μενού",
      nfc: "NFC",
      appointments: "Ραντεβού",
      orders: "Παραγγελίες",
    };

    return (
      <main className="min-h-screen bg-[#F6F6F4] px-5 py-10 font-sans text-[#222] sm:px-8 sm:py-16">
        <section className="mx-auto w-full max-w-[760px] overflow-hidden rounded-[30px] border border-black/10 bg-white shadow-[0_30px_80px_-45px_rgba(34,34,34,0.35)]">
          <div className="border-b border-black/[0.06] p-6 sm:p-10">
            <img
              src={WORDMARK}
              alt="Zisto"
              className="h-7 w-auto"
              draggable={false}
            />

            <p className="mt-10 text-[10px] font-black uppercase tracking-[0.24em] text-[#DC2727]">
              Χρεώσεις Zisto
            </p>
            <h1 className="mt-3 text-[36px] font-black leading-[0.95] tracking-[-0.05em] sm:text-[52px]">
              Η συνδρομή σου είναι έτοιμη.
            </h1>
            <p className="mt-5 max-w-xl text-[14px] leading-7 text-[#222]/55">
              {isOwner
                ? "Έλεγξε τη συμφωνία της επιχείρησής σου και ενεργοποίησε τη συνδρομή για να ανοίξει το Zisto dashboard."
                : "Η συνδρομή έχει δημιουργηθεί και περιμένει ενεργοποίηση από τον ιδιοκτήτη της επιχείρησης."}
            </p>
          </div>

          <div className="p-6 sm:p-10">
            <div className="rounded-[22px] bg-[#F6F6F4] p-5 sm:p-6">
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
                Επιχείρηση
              </p>
              <h2 className="mt-2 text-[24px] font-black tracking-[-0.035em]">
                {billingSetup.business.name}
              </h2>

              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <div className="rounded-[16px] bg-white p-5">
                  <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/35">
                    Χρέωση
                  </p>
                  <p className="mt-2 text-[27px] font-black tracking-[-0.04em]">
                    {formatMoney(
                      totalCents,
                      subscription.currency,
                    )}
                  </p>
                  <p className="mt-1 text-[11px] text-[#222]/45">
                    {intervalLabel(
                      subscription.billing_interval_months,
                    )}{" "}
                    · περιλαμβάνει {subscription.vat_rate}% ΦΠΑ
                  </p>
                </div>

                <div className="rounded-[16px] bg-white p-5">
                  <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#222]/35">
                    Email χρέωσης
                  </p>
                  <p className="mt-2 break-all text-[13px] font-black">
                    {userEmail || "—"}
                  </p>
                  <p className="mt-1 text-[11px] text-[#222]/45">
                    Η απόδειξη της πληρωμής θα συνδεθεί με αυτό το email.
                  </p>
                </div>
              </div>
            </div>

            {isOwner && (
              <div className="mt-5 rounded-[20px] border border-black/[0.08] p-5 sm:p-6">
                <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#DC2727]">
                  Στοιχεία τιμολόγησης
                </p>
                <p className="mt-2 text-[12px] leading-6 text-[#222]/50">
                  Συμπλήρωσέ τα πριν την πρώτη πληρωμή. Το email πληρωμής παραμένει το email του owner.
                </p>

                {loadingInitialBillingProfile ? (
                  <div className="mt-5 rounded-[14px] bg-[#F6F6F4] p-5 text-[12px] font-semibold text-[#222]/45">
                    Φόρτωση στοιχείων...
                  </div>
                ) : (
                  <div className="mt-5 grid gap-4 sm:grid-cols-2">
                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#222]/40">
                        Επωνυμία *
                      </span>
                      <input
                        value={initialBillingProfile.legal_name}
                        onChange={(event) =>
                          setInitialBillingProfile((current) => ({
                            ...current,
                            legal_name: event.target.value,
                          }))
                        }
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-3.5 text-[13px] font-semibold outline-none focus:border-[#222]"
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#222]/40">
                        Email παραστατικών *
                      </span>
                      <input
                        type="email"
                        value={initialBillingProfile.invoice_email}
                        onChange={(event) =>
                          setInitialBillingProfile((current) => ({
                            ...current,
                            invoice_email: event.target.value,
                          }))
                        }
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-3.5 text-[13px] font-semibold outline-none focus:border-[#222]"
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#222]/40">
                        ΑΦΜ *
                      </span>
                      <input
                        value={initialBillingProfile.tax_id}
                        onChange={(event) =>
                          setInitialBillingProfile((current) => ({
                            ...current,
                            tax_id: event.target.value,
                          }))
                        }
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-3.5 text-[13px] font-semibold outline-none focus:border-[#222]"
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#222]/40">
                        ΔΟΥ
                      </span>
                      <input
                        value={initialBillingProfile.tax_office}
                        onChange={(event) =>
                          setInitialBillingProfile((current) => ({
                            ...current,
                            tax_office: event.target.value,
                          }))
                        }
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-3.5 text-[13px] font-semibold outline-none focus:border-[#222]"
                      />
                    </label>

                    <label className="space-y-2 sm:col-span-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#222]/40">
                        Διεύθυνση *
                      </span>
                      <input
                        value={initialBillingProfile.address_line1}
                        onChange={(event) =>
                          setInitialBillingProfile((current) => ({
                            ...current,
                            address_line1: event.target.value,
                          }))
                        }
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-3.5 text-[13px] font-semibold outline-none focus:border-[#222]"
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#222]/40">
                        Πόλη *
                      </span>
                      <SearchableSelect
                        value={initialBillingProfile.city}
                        onChange={(city) =>
                          setInitialBillingProfile((current) => ({
                            ...current,
                            city,
                          }))
                        }
                        loadOptions={loadGreekSettlements}
                        placeholder="Αναζήτησε πόλη ή οικισμό"
                        emptyMessage="Δεν βρέθηκε πόλη ή οικισμός."
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#222]/40">
                        Περιφέρεια
                      </span>
                      <SearchableSelect
                        value={initialBillingProfile.region}
                        onChange={(region) =>
                          setInitialBillingProfile((current) => ({
                            ...current,
                            region,
                          }))
                        }
                        options={GREEK_REGIONS}
                        placeholder="Αναζήτησε περιφέρεια"
                        emptyMessage="Δεν βρέθηκε περιφέρεια."
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#222]/40">
                        Τ.Κ. *
                      </span>
                      <input
                        value={initialBillingProfile.postal_code}
                        onChange={(event) =>
                          setInitialBillingProfile((current) => ({
                            ...current,
                            postal_code: event.target.value,
                          }))
                        }
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-3.5 text-[13px] font-semibold outline-none focus:border-[#222]"
                      />
                    </label>

                    <label className="space-y-2 sm:col-span-2">
                      <span className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#222]/40">
                        Δραστηριότητα
                      </span>
                      <input
                        value={initialBillingProfile.activity}
                        onChange={(event) =>
                          setInitialBillingProfile((current) => ({
                            ...current,
                            activity: event.target.value,
                          }))
                        }
                        className="w-full rounded-[14px] border border-black/10 bg-[#F6F6F4] px-4 py-3.5 text-[13px] font-semibold outline-none focus:border-[#222]"
                      />
                    </label>
                  </div>
                )}
              </div>
            )}

            {billingSetup.business.dashboard_modules.length > 0 && (
              <div className="mt-5 rounded-[20px] border border-black/[0.08] p-5 sm:p-6">
                <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
                  Τι περιλαμβάνει
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {billingSetup.business.dashboard_modules.map(
                    (module) => (
                      <span
                        key={module}
                        className="rounded-full bg-[#F6F6F4] px-4 py-2 text-[11px] font-bold"
                      >
                        {moduleLabels[module] ?? module}
                      </span>
                    ),
                  )}
                </div>
              </div>
            )}

            {subscription.notes && (
              <div className="mt-5 rounded-[20px] border border-black/[0.08] p-5 sm:p-6">
                <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#222]/35">
                  Συμφωνία
                </p>
                <p className="mt-3 text-[13px] leading-6 text-[#222]/65">
                  {subscription.notes}
                </p>
              </div>
            )}

            {analyticsError && (
              <p className="mt-5 rounded-[14px] bg-red-50 px-4 py-3 text-[11px] font-semibold text-red-700">
                {analyticsError}
              </p>
            )}

            {isOwner ? (
              <>
                <button
                  type="button"
                  disabled={openingInitialCheckout}
                  onClick={() =>
                    void openInitialSubscriptionCheckout()
                  }
                  className="mt-7 flex w-full items-center justify-between rounded-full bg-[#222] px-6 py-4 text-[11px] font-black uppercase tracking-[0.16em] text-white transition hover:bg-[#DC2727] disabled:opacity-50"
                >
                  <span>
                    {openingInitialCheckout
                      ? "Άνοιγμα Stripe..."
                      : "Ενεργοποίηση συνδρομής"}
                  </span>
                  <span>→</span>
                </button>

                <p className="mt-4 text-center text-[10px] leading-5 text-[#222]/40">
                  Θα μεταφερθείς στο ασφαλές Stripe Checkout. Με την επιτυχημένη πληρωμή το dashboard ενεργοποιείται αυτόματα.
                </p>
              </>
            ) : (
              <div className="mt-7 rounded-[18px] bg-amber-50 p-5 text-[12px] font-bold leading-6 text-amber-900">
                Περιμένουμε τον ιδιοκτήτη της επιχείρησης να ολοκληρώσει την πρώτη πληρωμή.
              </div>
            )}

            <div className="mt-6 flex items-center justify-between gap-4 border-t border-black/[0.06] pt-5">
              <a
                href="/#/payments"
                className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#222]/45 underline underline-offset-4"
              >
                Πολιτική πληρωμών
              </a>
              <button
                type="button"
                onClick={async () => {
                  await supabase.auth.signOut();
                  window.location.hash = "/login";
                }}
                className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#222]/45"
              >
                Αποσύνδεση
              </button>
            </div>
          </div>
        </section>
      </main>
    );
  }

  async function reactivateCancelledSubscription() {
    try {
      setReactivatingSubscription(true);

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        window.location.hash = "/login";
        return;
      }

      const query = businessId
        ? `?business_id=${encodeURIComponent(
            businessId,
          )}&view=subscription`
        : "?view=subscription";

      const response = await fetch(
        `/api/analytics${query}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type":
              "application/json",
            Authorization:
              `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            action:
              "resume_renewal",
          }),
        },
      );

      const result =
        await response.json();

      if (!response.ok) {
        throw new Error(
          result.error ||
            "Δεν ήταν δυνατή η επανενεργοποίηση.",
        );
      }

      if (
        typeof result.checkout_url ===
          "string" &&
        result.checkout_url
      ) {
        window.location.href =
          result.checkout_url;
        return;
      }

      window.location.reload();
    } catch (error) {
      console.error(
        "Subscription reactivation failed:",
        error,
      );
      setAnalyticsError(
        error instanceof Error
          ? error.message
          : "Δεν ήταν δυνατή η επανενεργοποίηση.",
      );
    } finally {
      setReactivatingSubscription(false);
    }
  }

  if (subscriptionSuspended) {
    const isCancelled =
      subscriptionBlockReason ===
      "cancelled";

    return (
      <main className="grid min-h-screen place-items-center bg-[#F6F6F4] px-6 font-sans text-[#222]">
        <section className="w-full max-w-2xl rounded-[32px] border border-black/10 bg-white p-8 text-center shadow-sm sm:p-12">
          <img
            src={WORDMARK}
            alt="Zisto"
            className="mx-auto h-9 w-auto"
            draggable={false}
          />
          <p className="mt-10 text-[11px] font-black uppercase tracking-[0.24em] text-[#DC2727]">
            {isCancelled
              ? "Συνδρομή ακυρωμένη"
              : "Συνδρομή σε παύση"}
          </p>
          <h1 className="mt-4 text-4xl font-black tracking-[-0.05em] sm:text-5xl">
            {isCancelled
              ? "Η συνδρομή σου ακυρώθηκε."
              : "Η πρόσβασή σου έχει τεθεί προσωρινά σε παύση."}
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-sm leading-7 text-[#666] sm:text-base">
            {isCancelled
              ? "Η αυτόματη συνδρομή Zisto έχει ακυρωθεί. Μπορείς να την επανενεργοποιήσεις και να συνεχίσεις από εκεί που σταμάτησες."
              : "Υπάρχει εκκρεμής πληρωμή για την υπηρεσία Zisto. Μόλις τακτοποιηθεί, η πρόσβαση στο dashboard θα ενεργοποιηθεί ξανά."}
          </p>

          {isCancelled ? (
            <button
              type="button"
              disabled={
                reactivatingSubscription
              }
              onClick={() =>
                void reactivateCancelledSubscription()
              }
              className="mt-8 inline-flex rounded-2xl bg-[#222] px-6 py-4 text-sm font-bold text-white transition hover:bg-[#DC2727] disabled:opacity-50"
            >
              {reactivatingSubscription
                ? "Επανενεργοποίηση..."
                : "Επανενεργοποίηση συνδρομής"}
            </button>
          ) : (
            <a
              href="mailto:zisto.gr@gmail.com"
              className="mt-8 inline-flex rounded-2xl bg-[#222] px-6 py-4 text-sm font-bold text-white transition hover:bg-[#DC2727]"
            >
              Επικοινωνία με Zisto
            </a>
          )}
          <button
            type="button"
            onClick={async () => {
              await supabase.auth.signOut();
              window.location.hash = "/login";
            }}
            className="mt-4 block w-full text-xs font-bold text-[#777] transition hover:text-[#222]"
          >
            Αποσύνδεση
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#F6F6F4] font-sans text-[#222]">
      {/* Sidebar backdrop keeps the rail dark while its menu scrolls. */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-y-0 left-0 z-40 w-[280px] bg-[#222] ${orderView ? "hidden" : "hidden lg:block"}`}
      />
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex h-[100dvh] max-h-[100dvh] w-[280px] flex-col overflow-y-auto overscroll-y-contain bg-[#222] p-6 text-white transition-transform duration-500 ${orderView?"":"lg:translate-x-0"} ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between">
          <a href="/">
            <img
              src={WORDMARKWHITE}
              alt="Zisto"
              className="h-8 w-auto"
              draggable={false}
            />
          </a>

          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="grid h-10 w-10 place-items-center rounded-full border border-white/10 text-white lg:hidden"
            aria-label="Κλείσιμο μενού"
          >
            ×
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setActiveTab("business_center");
            setSidebarOpen(false);
          }}
          className={`mt-12 w-full rounded-[16px] border p-4 text-left transition ${
            activeTab === "business_center"
              ? "border-[#DC2727] bg-[#DC2727]/10"
              : "border-white/10 bg-white/[0.04] hover:border-white/25 hover:bg-white/[0.07]"
          }`}
        >
          <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-white/35">
            Επιχείρηση · Ρυθμίσεις
          </p>

          <div className="mt-4 flex items-center gap-3">
            <div className="h-11 w-11 flex-shrink-0 overflow-hidden rounded-full bg-[#DC2727] text-[15px] font-black">
              {analytics?.business.profile_image_url ? (
                <img
                  src={analytics.business.profile_image_url}
                  alt={businessName}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="grid h-full w-full place-items-center">
                  {clientInitial}
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-bold">
                {businessName}
              </p>
              <p className="mt-1 truncate text-[10px] text-white/40">
                {businessLocation}
              </p>
            </div>

            <span className="text-white/35">
              →
            </span>
          </div>
        </button>

        <nav className="mt-10 flex flex-col gap-2">
          {visibleNavItems.map((item) => {
            if(item.id === "menu") return <div key="menu">
              <button type="button" aria-expanded={menuExpanded} aria-controls="dashboard-menu-subnav" onClick={()=>setMenuExpanded(!menuExpanded)} className={'flex w-full items-center gap-4 rounded-[12px] px-4 py-3.5 text-left text-[12px] font-bold transition-colors '+(activeTab === 'menu' || activeTab === 'menu_management' ? 'bg-[#DC2727] text-white' : 'text-white/50 hover:bg-white/[0.06] hover:text-white')}>
                <span className="w-4 text-center">{item.icon}</span><span className="flex-1">Μενού</span><svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{transform:menuExpanded?'rotate(180deg)':'none',transition:'transform .2s'}}><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
              </button>
              {menuExpanded && <div id="dashboard-menu-subnav" className="dashboard-menu-subnav">{([{id:'menu',label:'Στατιστικά'},{id:'menu_management',label:'Διαχείριση'}] as const).map(sub=><button type="button" key={sub.id} aria-current={activeTab===sub.id?'page':undefined} onClick={()=>{setActiveTab(sub.id);setSidebarOpen(false);}}>{sub.label}</button>)}</div>}
            </div>;
            const isActive = activeTab === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setSidebarOpen(false);
                }}
                className={`flex w-full items-center gap-4 rounded-[12px] px-4 py-3.5 text-left text-[12px] font-bold transition-colors ${
                  isActive
                    ? "bg-[#DC2727] text-white"
                    : "text-white/50 hover:bg-white/[0.06] hover:text-white"
                }`}
                aria-current={isActive ? "page" : undefined}
              >
                <span className="w-4 text-center">{item.icon}</span>
                {item.label}
              </button>
            );
          })}
          {isFortyTalesFox && (
            <>
              <div>
                <button
                  type="button"
                  aria-expanded={tablesExpanded}
                  aria-controls="dashboard-tables-subnav"
                  onClick={() => setTablesExpanded((open) => !open)}
                  className={`flex w-full items-center gap-4 rounded-[12px] px-4 py-3.5 text-left text-[12px] font-bold transition-colors ${activeTab === "table_map" || activeTab === "nfc" ? "bg-[#DC2727] text-white" : "text-white/50 hover:bg-white/[0.06] hover:text-white"}`}
                >
                  <span className="w-4 text-center">▦</span>
                  <span className="flex-1">Τραπέζια</span>
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{transform:tablesExpanded?"rotate(180deg)":"none",transition:"transform .2s"}}><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                </button>
                {tablesExpanded && (
                  <div id="dashboard-tables-subnav" className="dashboard-menu-subnav">
                    {([
                      { id: "table_map", label: "Κάτοψη" },
                      { id: "nfc", label: "NFC κάρτες" },
                    ] as const).map((sub) => (
                      <button
                        type="button"
                        key={sub.id}
                        aria-current={activeTab === sub.id ? "page" : undefined}
                        onClick={() => {
                          setActiveTab(sub.id);
                          setSidebarOpen(false);
                        }}
                      >
                        {sub.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <button
                  type="button"
                  aria-expanded={reservationsExpanded}
                  aria-controls="dashboard-reservations-subnav"
                  onClick={() => setReservationsExpanded((open) => !open)}
                  className={`flex w-full items-center gap-4 rounded-[12px] px-4 py-3.5 text-left text-[12px] font-bold transition-colors ${activeTab === "reservation_stats" || activeTab === "reservation_calendar" ? "bg-[#DC2727] text-white" : "text-white/50 hover:bg-white/[0.06] hover:text-white"}`}
                >
                  <span className="w-4 text-center">◷</span>
                  <span className="flex-1">Κρατήσεις</span>
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{transform:reservationsExpanded?"rotate(180deg)":"none",transition:"transform .2s"}}><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                </button>
                {reservationsExpanded && (
                  <div id="dashboard-reservations-subnav" className="dashboard-menu-subnav">
                    {([
                      { id: "reservation_stats", label: "Στατιστικά" },
                      { id: "reservation_calendar", label: "Ημερολόγιο" },
                    ] as const).map((sub) => (
                      <button
                        type="button"
                        key={sub.id}
                        aria-current={activeTab === sub.id ? "page" : undefined}
                        onClick={() => {
                          setActiveTab(sub.id);
                          setSidebarOpen(false);
                        }}
                      >
                        {sub.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </nav>

        <div className="mt-auto space-y-4">
          <button
            type="button"
            onClick={async () => {
              await supabase.auth.signOut();
              window.location.hash = "/login";
            }}
            className="flex w-full items-center gap-3 border-t border-white/10 pt-6 text-left text-[10px] font-bold uppercase tracking-[0.18em] text-white/40 transition-colors hover:text-white"
          >
            ↪ Αποσύνδεση
          </button>

          <a
            href="/"
            className="flex items-center gap-3 text-[10px] font-bold uppercase tracking-[0.18em] text-white/40 transition-colors hover:text-white"
          >
            ← Επιστροφή στο site
          </a>
        </div>
      </aside>

      {sidebarOpen && (
        <button
          type="button"
          aria-label="Κλείσιμο overlay"
          onClick={() => setSidebarOpen(false)}
          className={`fixed inset-0 z-40 bg-black/35 backdrop-blur-sm ${orderView?"":"lg:hidden"}`}
        />
      )}

      {isHotel&&currentId&&<HotelOrders key={currentId} business={currentId} open={orderView} menu={()=>setSidebarOpen(true)} show={()=>{setActiveTab("orders");setSidebarOpen(false)}}/>}
      {!orderView&&<div className="min-h-screen lg:pl-[280px]">
        <header className="sticky top-0 z-30 h-20 border-b border-black/5 bg-[#F6F6F4]/85 px-5 backdrop-blur-xl md:px-8 lg:px-10">
          <DashboardAppear
            delay={80}
            className="flex h-full items-center justify-between"
          >
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="grid h-11 w-11 place-items-center rounded-full border border-black/10 bg-white lg:hidden"
              aria-label="Άνοιγμα μενού"
            >
              ☰
            </button>
      
            <p className="hidden text-[10px] font-bold uppercase tracking-[0.22em] text-[#222]/35 sm:block">
              {new Intl.DateTimeFormat("el-GR", {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric",
                timeZone: "Europe/Athens",
              }).format(new Date())}
            </p>
      
            <div className="flex items-center gap-3">
              <div className="hidden text-right sm:block">
                <p className="max-w-[150px] truncate text-[11px] font-bold">
                  {clientDisplayName}
                </p>
      
                <p className="text-[9px] uppercase tracking-[0.15em] text-[#222]/35">
                  {analytics?.membership_role ?? "client"}
                </p>
              </div>
      
              <div className="grid h-10 w-10 place-items-center rounded-full bg-[#222] text-[12px] font-black text-white">
                {clientInitial}
              </div>
            </div>
          </DashboardAppear>
        </header>
        
        <div className="mx-auto w-full max-w-[1600px] px-5 py-10 md:px-8 lg:px-10 lg:py-14">
          
          <DashboardAppear
            key={awaitingApproval ? "approval" : activeTab}
          >
            {awaitingApproval ? (
              <PendingApproval
                email={userEmail}
                onSignOut={async () => {
                  await supabase.auth.signOut();
                  window.location.hash = "/login";
                }}
              />
            ) : (
              <>
                {activeTab === "analytics" &&
                analytics ? (
                  <AnalyticsTab analytics={analytics} />
                ) : activeTab === "reviews" &&
                  analytics ? (
                  <ReviewsTab analytics={analytics} />
                ) : activeTab === "menu_management" ? (
                  <MenuManagement businessId={analytics?.business_id ?? businessId} />
                ) : activeTab === "menu" &&
                  analytics ? (
                  <MenuTab analytics={analytics} />
                ) : activeTab === "nfc" ? (
                  <NfcCardsTab
                    cards={cards}
                    loading={cardsLoading}
                    error={cardsError}
                    businessId={businessId}
                    onCardDeleted={(cardId) => {
                      deletedCardIds.current.add(cardId);
                      setCards(currentCards => currentCards.filter(card => card.id !== cardId));
                    }}
                    onCardUpdated={(updatedCard) => {
                      setCards((currentCards) =>
                        currentCards.map((card) =>
                          card.id === updatedCard.id
                            ? updatedCard
                            : card,
                        ),
                      );
                    }}
                  />
                ) : activeTab === "appointments" ? (
                  <AppointmentsTab
                    businessId={businessId}
                  />
                ) : isFortyTalesFox &&
                  (activeTab === "table_map" ||
                    activeTab === "reservation_stats" ||
                    activeTab === "reservation_calendar") ? (
                  <RestaurantReservationsTab
                    businessId={analytics?.business_id ?? businessId ?? ""}
                    view={activeTab}
                    onNfcCardCreated={(createdCard) => {
                      setCards((currentCards) => [
                        createdCard as NfcCard,
                        ...currentCards,
                      ]);
                    }}
                    onNfcCardUpdated={(updatedCard) => {
                      const card = updatedCard as NfcCard;
                      setCards((currentCards) =>
                        currentCards.map((currentCard) =>
                          currentCard.id === card.id ? { ...currentCard, ...card } : currentCard,
                        ),
                      );
                    }}
                    onNfcCardDeleted={(cardId) => {
                      deletedCardIds.current.add(cardId);
                      setCards((currentCards) => currentCards.filter((card) => card.id !== cardId));
                    }}
                  />
                ) : activeTab === "business_center" &&
                  analytics ? (
                  <SettingsTab
                    analytics={analytics}
                    userEmail={userEmail}
                    onAnalyticsChange={
                      setAnalytics
                    }
                    onSubscriptionBlocked={(
                      reason,
                    ) => {
                      setSubscriptionBlockReason(
                        reason,
                      );
                      setSubscriptionSuspended(
                        true,
                      );
                    }}
                    onLogout={async () => {
                      await supabase.auth.signOut();
                      window.location.hash = "/login";
                    }}
                  />
                ) : (
                  <DashboardTabPlaceholder
                    tab={activeTab}
                    analytics={analytics}
                  />
                )}
              </>
            )}
          </DashboardAppear>
          
    </div>
   </div>}
      
      {!orderView && showTutorial && analytics && (
        <DashboardTutorial
          step={tutorialStep}
          onNext={async () => {
            if (tutorialStep < 2) {
              setTutorialStep((value) => value + 1);
              return;
            }

            const {
              data: { session },
            } = await supabase.auth.getSession();

            if (session) {
              window.localStorage.setItem(
                `zisto_tutorial_${session.user.id}`,
                "completed",
              );
            }

            setShowTutorial(false);
          }}
          onBack={() =>
            setTutorialStep((value) => Math.max(0, value - 1))
          }
          onSkip={async () => {
            const {
              data: { session },
            } = await supabase.auth.getSession();

            if (session) {
              window.localStorage.setItem(
                `zisto_tutorial_${session.user.id}`,
                "completed",
              );
            }

            setShowTutorial(false);
          }}
        />
      )}
    </main>
  );
}

function hasAnalyticsConsent() {
  if (typeof window === "undefined") {
    return false;
  }

  return (
    window.localStorage.getItem(
      "zisto_cookie_consent",
    ) === "accepted"
  );
}
/* ================================================================== */
/*  COOKIES                                                           */
/* ================================================================== */
function CookieConsent() {
  const [visible, setVisible] =
    useState(false);

  useEffect(() => {
    const consent =
      window.localStorage.getItem(
        "zisto_cookie_consent",
      );
  
    const consentDate =
      window.localStorage.getItem(
        "zisto_cookie_consent_date",
      );
  
    const SIX_MONTHS =
      1000 * 60 * 60 * 24 * 30 * 6;
  
    if (!consent || !consentDate) {
      setVisible(true);
      return;
    }
  
    const consentTime =
      new Date(consentDate).getTime();
  
    const isExpired =
      Number.isNaN(consentTime) ||
      Date.now() - consentTime >
        SIX_MONTHS;
  
    if (isExpired) {
      window.localStorage.removeItem(
        "zisto_cookie_consent",
      );
  
      window.localStorage.removeItem(
        "zisto_cookie_consent_date",
      );
  
      setVisible(true);
    }
  }, []);

    useEffect(() => {
    const openCookieSettings = () => {
      setVisible(true);
    };
  
    window.addEventListener(
      "zisto-open-cookie-settings",
      openCookieSettings,
    );
  
    return () => {
      window.removeEventListener(
        "zisto-open-cookie-settings",
        openCookieSettings,
      );
    };
  }, []);

  if (!visible) {
    return null;
  }

  function saveConsent(
    value: "accepted" | "rejected",
  ) {
    window.localStorage.setItem(
      "zisto_cookie_consent",
      value,
    );

    window.localStorage.setItem(
      "zisto_cookie_consent_date",
      new Date().toISOString(),
    );
    
    window.dispatchEvent(
      new CustomEvent(
        "zisto-cookie-consent-changed",
        {
          detail: {
            analytics:
              value === "accepted",
          },
        },
      ),
    );
    
    setVisible(false);
    }
  return (
    <div className="fixed bottom-4 left-4 right-4 z-[999999] mx-auto max-w-[720px] rounded-[22px] border border-white/10 bg-[#222] p-5 text-white shadow-[0_30px_80px_rgba(0,0,0,0.28)] md:bottom-6 md:p-6">
      <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#DC2727]">
        Cookies & Privacy
      </p>

      <p className="mt-3 text-[13px] leading-relaxed text-white/70 md:text-[14px]">
        Χρησιμοποιούμε απαραίτητες τεχνολογίες
        για τη λειτουργία του Zisto. Προαιρετικά
        analytics ενεργοποιούνται μόνο με τη
        συγκατάθεσή σου.{" "}
        <a
          href="/#/cookies"
          className="font-semibold text-white underline decoration-white/40 underline-offset-4 transition hover:decoration-white"
        >
          Μάθε περισσότερα
        </a>
      </p>

      <div className="mt-5 grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() =>
            saveConsent("rejected")
          }
          className="rounded-full border border-white/20 px-5 py-3.5 text-[10px] font-bold uppercase tracking-[0.16em] transition hover:border-white/50"
        >
          Απόρριψη
        </button>

        <button
          type="button"
          onClick={() =>
            saveConsent("accepted")
          }
          className="rounded-full bg-[#DC2727] px-5 py-3.5 text-[10px] font-bold uppercase tracking-[0.16em] text-white transition hover:bg-white hover:text-[#222]"
        >
          Αποδοχή
        </button>
      </div>
    </div>
  );
}

/* ================================================================== */

function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-white font-sans text-[#222]">
      <header className="border-b border-black/10">
        <div className="mx-auto flex h-20 w-full max-w-[1100px] items-center justify-between px-5 md:px-10">
          <a
            href="/#/"
            aria-label="Zisto — αρχική"
          >
            <img
              src={WORDMARK}
              alt="Zisto"
              className="h-7 w-auto"
              draggable={false}
            />
          </a>

          <a
            href="/#/"
            className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#222]/60 transition hover:text-[#222]"
          >
            ← Πίσω
          </a>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[900px] px-5 py-20 md:px-10 md:py-28">
        <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-[#DC2727]">
          Privacy
        </p>

        <h1 className="mt-5 text-[13vw] font-black leading-[0.9] tracking-[-0.045em] md:text-[64px]">
          Πολιτική
          <br />
          Απορρήτου.
        </h1>

        <p className="mt-8 max-w-2xl text-[16px] leading-relaxed text-[#222]/60">
          Η παρούσα Πολιτική Απορρήτου εξηγεί πώς
          το Zisto συλλέγει, χρησιμοποιεί και
          προστατεύει προσωπικά δεδομένα κατά τη
          χρήση της ιστοσελίδας και των υπηρεσιών του.
        </p>

        <div className="mt-16 space-y-14 border-t border-black/10 pt-14">

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              01 — Υπεύθυνος επεξεργασίας
            </p>

            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Ποιος διαχειρίζεται τα δεδομένα
            </h2>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Υπεύθυνος επεξεργασίας για τις
              υπηρεσίες του Zisto είναι το Zisto.
              Για θέματα σχετικά με προσωπικά
              δεδομένα μπορείς να επικοινωνήσεις
              στο:
            </p>

            <a
              href="mailto:zisto.gr@gmail.com"
              className="mt-4 inline-block text-[15px] font-bold underline decoration-[#DC2727] decoration-2 underline-offset-4"
            >
              zisto.gr@gmail.com
            </a>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              02 — Δεδομένα
            </p>

            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Τι δεδομένα επεξεργαζόμαστε
            </h2>

            <div className="mt-5 space-y-4 text-[15px] leading-relaxed text-[#222]/65">
              <p>
                <strong className="text-[#222]">
                  Στοιχεία λογαριασμού:
                </strong>{" "}
                email, στοιχεία σύνδεσης και
                αναγνωριστικά που απαιτούνται για
                authentication και διαχείριση του
                λογαριασμού.
              </p>

              <p>
                <strong className="text-[#222]">
                  Στοιχεία επιχείρησης:
                </strong>{" "}
                όνομα επιχείρησης, τοποθεσίες,
                projects, NFC κάρτες και ρυθμίσεις
                που δημιουργούνται μέσα στην
                πλατφόρμα.
              </p>

              <p>
                <strong className="text-[#222]">
                  Δεδομένα χρήσης:
                </strong>{" "}
                συμβάντα όπως επισκέψεις,
                NFC taps, QR scans, ανοίγματα
                μενού και review links όταν αυτά
                καταγράφονται από υπηρεσίες Zisto.
              </p>

              <p>
                <strong className="text-[#222]">
                  Επικοινωνία:
                </strong>{" "}
                στοιχεία και περιεχόμενο που
                αποστέλλεται όταν επικοινωνείς
                μαζί μας ή λαμβάνεις πρόσκληση
                για χρήση της υπηρεσίας.
              </p>
            </div>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              03 — Σκοποί
            </p>

            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Γιατί χρησιμοποιούνται
            </h2>

            <div className="mt-5 space-y-4 text-[15px] leading-relaxed text-[#222]/65">
              <p>
                Για τη δημιουργία και λειτουργία
                λογαριασμών και την παροχή των
                υπηρεσιών Zisto.
              </p>

              <p>
                Για τη διαχείριση NFC καρτών,
                projects, dashboard και
                επιχειρηματικών ρυθμίσεων.
              </p>

              <p>
                Για την ασφάλεια, την πρόληψη
                κατάχρησης και την τεχνική
                λειτουργία της πλατφόρμας.
              </p>

              <p>
                Για την παροχή analytics στις
                επιχειρήσεις σχετικά με τη χρήση
                των δικών τους Zisto pages.
              </p>

              <p>
                Για υποστήριξη και επικοινωνία
                σχετικά με την υπηρεσία.
              </p>
            </div>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              04 — Νομική βάση
            </p>

            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Νομική βάση επεξεργασίας
            </h2>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Ανάλογα με την περίπτωση, η
              επεξεργασία βασίζεται στην εκτέλεση
              της υπηρεσίας ή σε προσυμβατικά
              μέτρα, σε νόμιμα συμφέροντα που
              σχετίζονται με την ασφάλεια και
              λειτουργία της πλατφόρμας, σε
              νομικές υποχρεώσεις ή στη
              συγκατάθεση του χρήστη όταν αυτή
              απαιτείται.
            </p>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              05 — Πάροχοι
            </p>

            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Ποιοι μπορεί να επεξεργάζονται δεδομένα
            </h2>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Για τη λειτουργία της υπηρεσίας
              χρησιμοποιούνται εξωτερικοί πάροχοι
              τεχνολογικής υποδομής, hosting,
              authentication, βάσεων δεδομένων
              και αποστολής email.
            </p>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Σήμερα η τεχνική υποδομή του Zisto
              περιλαμβάνει υπηρεσίες όπως
              Supabase, Vercel και Resend.
              Οι πάροχοι αυτοί επεξεργάζονται
              δεδομένα μόνο στο μέτρο που
              απαιτείται για την παροχή των
              αντίστοιχων υπηρεσιών.
            </p>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              06 — Διατήρηση
            </p>

            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Για πόσο κρατάμε τα δεδομένα
            </h2>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Τα δεδομένα διατηρούνται μόνο για
              όσο είναι απαραίτητα για τους
              σκοπούς για τους οποίους
              συλλέχθηκαν, για όσο ο λογαριασμός
              ή η υπηρεσία παραμένει ενεργή και
              για όσο απαιτείται από τυχόν
              νομικές ή συμβατικές υποχρεώσεις.
            </p>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              07 — Δικαιώματα
            </p>

            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Τα δικαιώματά σου
            </h2>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Σύμφωνα με τον GDPR, ανάλογα με την
              περίπτωση μπορείς να ζητήσεις
              πρόσβαση, διόρθωση, διαγραφή,
              περιορισμό της επεξεργασίας,
              φορητότητα των δεδομένων ή να
              αντιταχθείς σε συγκεκριμένη
              επεξεργασία.
            </p>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Όταν η επεξεργασία βασίζεται στη
              συγκατάθεση, μπορείς να την
              ανακαλέσεις οποιαδήποτε στιγμή.
            </p>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Για την άσκηση δικαιώματος μπορείς
              να επικοινωνήσεις στο{" "}
              <a
                href="mailto:zisto.gr@gmail.com"
                className="font-bold underline decoration-[#DC2727] decoration-2 underline-offset-4"
              >
                zisto.gr@gmail.com
              </a>.
            </p>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              08 — Καταγγελία
            </p>

            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Αρχή Προστασίας Δεδομένων
            </h2>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Αν θεωρείς ότι η επεξεργασία των
              προσωπικών σου δεδομένων παραβιάζει
              τη νομοθεσία, έχεις δικαίωμα
              υποβολής καταγγελίας στην Ελληνική
              Αρχή Προστασίας Δεδομένων
              Προσωπικού Χαρακτήρα.
            </p>

            <a
              href="https://www.dpa.gr/"
              target="_blank"
              rel="noreferrer"
              className="mt-5 inline-block text-[15px] font-bold underline decoration-[#DC2727] decoration-2 underline-offset-4"
            >
              dpa.gr ↗
            </a>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              09 — Cookies
            </p>

            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Cookies & παρόμοιες τεχνολογίες
            </h2>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Περισσότερες πληροφορίες σχετικά
              με cookies και τις επιλογές
              συγκατάθεσης βρίσκονται στην
              Πολιτική Cookies.
            </p>

            <a
              href="/#/cookies"
              className="mt-5 inline-block text-[15px] font-bold underline decoration-[#DC2727] decoration-2 underline-offset-4"
            >
              Πολιτική Cookies →
            </a>
          </section>
        </div>

        <p className="mt-20 border-t border-black/10 pt-6 text-[11px] uppercase tracking-[0.18em] text-[#222]/35">
          Τελευταία ενημέρωση — Οκτώβριος 2026
        </p>
      </div>
    </main>
  );
}

/* ================================================================== */

function CookiePolicyPage() {
  return (
    <main className="min-h-screen bg-white font-sans text-[#222]">
      <header className="border-b border-black/10">
        <div className="mx-auto flex h-20 w-full max-w-[1100px] items-center justify-between px-5 md:px-10">
          <a
            href="/#/"
            aria-label="Zisto — αρχική"
          >
            <img
              src={WORDMARK}
              alt="Zisto"
              className="h-7 w-auto"
              draggable={false}
            />
          </a>

          <a
            href="/#/"
            className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#222]/60 transition hover:text-[#222]"
          >
            ← Πίσω
          </a>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[900px] px-5 py-20 md:px-10 md:py-28">
        <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-[#DC2727]">
          Privacy
        </p>

        <h1 className="mt-5 text-[13vw] font-black leading-[0.9] tracking-[-0.045em] md:text-[64px]">
          Cookies &
          <br />
          Privacy.
        </h1>

        <p className="mt-8 max-w-2xl text-[16px] leading-relaxed text-[#222]/60">
          Η παρούσα σελίδα εξηγεί πώς το Zisto
          χρησιμοποιεί cookies και παρόμοιες
          τεχνολογίες αποθήκευσης στον browser.
        </p>

        <div className="mt-16 space-y-14 border-t border-black/10 pt-14">

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              01 — Απαραίτητα
            </p>

            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Απαραίτητες τεχνολογίες
            </h2>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Χρησιμοποιούνται για βασικές
              λειτουργίες του Zisto, όπως η
              σύνδεση στον λογαριασμό, η
              διατήρηση μιας ενεργής συνεδρίας
              και η αποθήκευση των επιλογών
              απορρήτου σου.
            </p>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Οι τεχνολογίες αυτές είναι
              απαραίτητες για τη λειτουργία της
              υπηρεσίας και δεν χρησιμοποιούνται
              για διαφημιστική παρακολούθηση.
            </p>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              02 — Επιλογή cookies
            </p>

            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Η προτίμησή σου
            </h2>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Όταν επιλέγεις «Αποδοχή» ή
              «Απόρριψη», το Zisto αποθηκεύει
              αυτή την επιλογή τοπικά στον
              browser σου ώστε να μη χρειάζεται
              να απαντάς σε κάθε επίσκεψη.
            </p>

            <div className="mt-6 overflow-hidden rounded-[14px] border border-black/10">
              <div className="grid grid-cols-[1fr_auto] gap-4 border-b border-black/10 p-4">
                <div>
                  <p className="text-[13px] font-bold">
                    zisto_cookie_consent
                  </p>
                  <p className="mt-1 text-[12px] text-[#222]/50">
                    Αποθηκεύει την επιλογή
                    αποδοχής ή απόρριψης.
                  </p>
                </div>

                <span className="text-[11px] font-bold text-[#222]/50">
                  6 μήνες
                </span>
              </div>

              <div className="grid grid-cols-[1fr_auto] gap-4 p-4">
                <div>
                  <p className="text-[13px] font-bold">
                    zisto_cookie_consent_date
                  </p>
                  <p className="mt-1 text-[12px] text-[#222]/50">
                    Αποθηκεύει πότε δόθηκε η
                    τελευταία επιλογή.
                  </p>
                </div>

                <span className="text-[11px] font-bold text-[#222]/50">
                  6 μήνες
                </span>
              </div>
            </div>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              03 — Στατιστικά
            </p>

            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Προαιρετικά analytics
            </h2>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Αυτή τη στιγμή το δημόσιο landing
              page του Zisto δεν χρησιμοποιεί
              προαιρετικά cookies τρίτων όπως
              Google Analytics ή Meta Pixel.
            </p>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Αν στο μέλλον ενεργοποιηθούν
              προαιρετικά analytics, δεν θα
              ενεργοποιούνται πριν από τη
              συγκατάθεσή σου.
            </p>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              04 — Διαχείριση
            </p>

            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Αλλάζεις γνώμη;
            </h2>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Μπορείς οποιαδήποτε στιγμή να
              αλλάξεις την επιλογή σου μέσω του
              «Ρυθμίσεις cookies» στο κάτω μέρος
              της ιστοσελίδας.
            </p>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              05 — Επικοινωνία
            </p>

            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Ερωτήσεις για το απόρρητο;
            </h2>

            <a
              href="mailto:zisto.gr@gmail.com"
              className="mt-5 inline-block text-[15px] font-bold underline decoration-[#DC2727] decoration-2 underline-offset-4"
            >
              zisto.gr@gmail.com
            </a>
          </section>
        </div>

        <p className="mt-20 border-t border-black/10 pt-6 text-[11px] uppercase tracking-[0.18em] text-[#222]/35">
          Τελευταία ενημέρωση — Οκτώβριος 2026
        </p>
      </div>
    </main>
  );
}

/* ================================================================== */
/*  PAYMENT POLICY                                                    */
/* ================================================================== */

function PaymentPolicyPage() {
  return (
    <main className="min-h-screen bg-white font-sans text-[#222]">
      <header className="border-b border-black/10">
        <div className="mx-auto flex h-20 w-full max-w-[1100px] items-center justify-between px-5 md:px-10">
          <a href="/#/" aria-label="Zisto — αρχική">
            <img
              src={WORDMARK}
              alt="Zisto"
              className="h-7 w-auto"
              draggable={false}
            />
          </a>

          <a
            href="/#/"
            className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#222]/60 transition hover:text-[#222]"
          >
            ← Πίσω
          </a>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[900px] px-5 py-20 md:px-10 md:py-28">
        <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-[#DC2727]">
          Χρεώσεις
        </p>

        <h1 className="mt-5 text-[13vw] font-black leading-[0.9] tracking-[-0.045em] md:text-[64px]">
          Πολιτική Πληρωμών
          <br />
          & Συνδρομών.
        </h1>

        <p className="mt-8 max-w-2xl text-[16px] leading-relaxed text-[#222]/60">
          Η παρούσα πολιτική περιγράφει τον τρόπο χρέωσης,
          ανανέωσης, ακύρωσης και διαχείρισης καθυστερημένων
          πληρωμών για τις υπηρεσίες Zisto.
        </p>

        <div className="mt-16 space-y-14 border-t border-black/10 pt-14">
          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              01 — Χρέωση
            </p>
            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Custom τιμή ανά επιχείρηση
            </h2>
            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Η τιμή και η περίοδος χρέωσης συμφωνούνται
              ξεχωριστά με κάθε επιχείρηση. Πριν από την πρώτη
              πληρωμή εμφανίζονται το ποσό, η συχνότητα χρέωσης
              και τυχόν εφαρμοζόμενος ΦΠΑ.
            </p>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              02 — Αυτόματη ανανέωση
            </p>
            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Η συνδρομή ανανεώνεται αυτόματα
            </h2>
            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Με την ολοκλήρωση της πρώτης πληρωμής, ο πελάτης
              εξουσιοδοτεί την επαναλαμβανόμενη χρέωση σύμφωνα
              με τη συμφωνημένη περίοδο. Η συνδρομή συνεχίζεται
              μέχρι να ακυρωθεί.
            </p>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              03 — Τρόποι πληρωμής
            </p>
            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Ασφαλής επεξεργασία μέσω Stripe
            </h2>
            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Οι ηλεκτρονικές πληρωμές επεξεργάζονται μέσω
              Stripe. Οι διαθέσιμες μέθοδοι μπορεί να
              περιλαμβάνουν κάρτα, Apple Pay, Google Pay,
              SEPA Direct Debit ή άλλες συμβατές μεθόδους,
              ανάλογα με τη χώρα, τη συσκευή και τη
              διαθεσιμότητα του παρόχου.
            </p>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              04 — Αποτυχημένη πληρωμή
            </p>
            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              10 ημέρες περίοδος χάριτος
            </h2>
            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Αν μια επαναλαμβανόμενη πληρωμή αποτύχει, η
              συνδρομή μεταφέρεται σε κατάσταση καθυστέρησης
              και αποστέλλεται σχετική ενημέρωση. Η πρόσβαση
              παραμένει διαθέσιμη για έως 10 ημερολογιακές
              ημέρες από την ημερομηνία οφειλής.
            </p>
            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Αν η οφειλή δεν τακτοποιηθεί εντός της περιόδου
              χάριτος, η υπηρεσία μπορεί να τεθεί προσωρινά σε
              παύση. Μετά από επιτυχημένη πληρωμή, η πρόσβαση
              επανενεργοποιείται αυτόματα.
            </p>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              05 — Ακύρωση
            </p>
            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Ακύρωση πριν από την επόμενη ανανέωση
            </h2>
            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Η ακύρωση μπορεί να ζητηθεί οποιαδήποτε στιγμή
              πριν από την επόμενη ημερομηνία χρέωσης. Εκτός
              αν συμφωνηθεί διαφορετικά, η ακύρωση ισχύει για
              την επόμενη ανανέωση και η ήδη πληρωμένη περίοδος
              παραμένει ενεργή μέχρι τη λήξη της.
            </p>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              06 — Επιστροφές χρημάτων
            </p>
            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Refunds και λανθασμένες χρεώσεις
            </h2>
            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Πληρωμές για περίοδο υπηρεσίας που έχει ήδη
              ξεκινήσει δεν επιστρέφονται αναλογικά, εκτός αν
              υπάρχει λανθασμένη ή διπλή χρέωση, αδυναμία
              παροχής της συμφωνημένης υπηρεσίας ή άλλη
              περίπτωση όπου απαιτείται επιστροφή από την
              εφαρμοστέα νομοθεσία.
            </p>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              07 — Ειδική συμφωνία
            </p>
            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Η γραπτή συμφωνία υπερισχύει
            </h2>
            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#222]/65">
              Επειδή οι υπηρεσίες Zisto διαμορφώνονται custom,
              μπορεί να συμφωνηθούν ειδικοί εμπορικοί όροι με
              συγκεκριμένο πελάτη. Σε περίπτωση διαφοράς,
              υπερισχύει η ειδική γραπτή συμφωνία, με την
              επιφύλαξη τυχόν υποχρεωτικών διατάξεων του νόμου.
            </p>
          </section>

          <section>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-[#DC2727]">
              08 — Επικοινωνία
            </p>
            <h2 className="mt-4 text-[28px] font-black tracking-[-0.025em]">
              Θέμα με πληρωμή ή συνδρομή;
            </h2>
            <a
              href="mailto:zisto.gr@gmail.com"
              className="mt-5 inline-block text-[15px] font-bold underline decoration-[#DC2727] decoration-2 underline-offset-4"
            >
              zisto.gr@gmail.com
            </a>
          </section>
        </div>

        <p className="mt-20 border-t border-black/10 pt-6 text-[11px] uppercase tracking-[0.18em] text-[#222]/35">
          Τελευταία ενημέρωση — Νοέμβριος 2026
        </p>
      </div>
    </main>
  );
}

/* ================================================================== */
/*  ROOT                                                              */
/* ================================================================== */
function LandingPage() {
  return (
    <div className="bg-white font-sans text-[#222] antialiased">
      <CookieConsent />
      <Nav />
      <Hero />
      <Services />
      <HowItWorks />
      <CaseStudy />
      <ZistoConfiguratorSection />
      <Footer />
    </div>
  );
}

export function ZistoSite() {
  const isInvitationRoute = () => {
    if (typeof window === "undefined") {
      return false;
    }

    return new URLSearchParams(window.location.search).get("invite") === "1";
  };

  const getHashLocation = () => {
  if (typeof window === "undefined") {
    return {
      pathname: "/",
      searchParams: new URLSearchParams(),
    };
  }

  const rawHash =
    window.location.hash.replace(/^#/, "") || "/";

  const [pathname, search = ""] = rawHash.split("?");

  return {
    pathname,
    searchParams: new URLSearchParams(search),
  };
};

  const [hashLocation, setHashLocation] =
  useState(getHashLocation);

const route = hashLocation.pathname;
const selectedBusinessId =
  hashLocation.searchParams.get("business");

useEffect(() => {
  const handleHashChange = () => {
    const nextLocation = getHashLocation();
  
    // Landing-page anchors όπως #services, #how, #configure
    // δεν είναι routes και δεν πρέπει να κάνουν scroll στην κορυφή.
    if (!nextLocation.pathname.startsWith("/")) {
      setHashLocation({
        pathname: "/",
        searchParams: new URLSearchParams(),
      });
  
      return;
    }
  
    setHashLocation(nextLocation);
    window.scrollTo(0, 0);
  };

    window.addEventListener("hashchange", handleHashChange);

    return () => {
      window.removeEventListener("hashchange", handleHashChange);
    };
  }, []);

  if (isInvitationRoute()) {
    return <InvitationSetupPage />;
  }

  if (route === "/cookies") {
    return <CookiePolicyPage />;
  }

  if (route === "/privacy") {
    return <PrivacyPolicyPage />;
  }

  if (route === "/payments") {
    return <PaymentPolicyPage />;
  }

  if (route === "/login") {
    return <LoginPage />;
  }

  if (route === "/dashboard") {
    return (
      <DashboardPage
        businessId={selectedBusinessId}
      />
    );
  }
  
  if (route === "/admin") {
    return <AdminPage />;
  }

  return <LandingPage />;
}

