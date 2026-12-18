import type { AppIconKey, DemoApp, DemoAppDraft } from '@kenyx/shared';
import { FOOD, LOGISTICS } from './checks.ts';
import type { Fact } from './prompts.ts';

/*
 * What the admin panel of a given trade normally needs. The demo prompt gets the matching entry as
 * guidance, and a module the AI forgot is added from here with sample rows, without asking the AI
 * again. What the owner asked for always comes first; this only fills the gaps.
 *
 * To change a trade, edit its list in TRADE_MODULES: at most six modules each (a demo holds six;
 * Dashboard, Reports and Settings are always there besides), the most important first.
 */

type FactText = Pick<Fact, 'field' | 'value'>;
type ModuleDraft = DemoAppDraft['modules'][number];

/** One thing a module keeps track of, and the words that show a module already does. */
type Concept = readonly [label: string, pattern: RegExp];

export interface ModuleGuide {
  /** Menu label, one to three words */
  name: string;
  icon: AppIconKey;
  /** One sentence saying what the page is for; shown on the page when it is added from here */
  purpose: string;
  /** What it keeps track of, the main one first */
  covers: readonly Concept[];
  action: string;
  /** Key fields, as the headers of its list */
  fields: readonly string[];
  /** The steps the work moves through, in order; empty when it does not move */
  stages: readonly string[];
  /** Sample rows, one cell per field. {c} is the currency, {p1} to {p3} products of the business. */
  rows: readonly string[];
  /** Included only when the facts or needs mention this */
  onlyIf?: RegExp;
  /** Left out when the facts say this */
  notIf?: RegExp;
}

export const TRADE_KEYS = [
  'wholesale',
  'retail',
  'machining',
  'manufacturing',
  'transport',
  'dairy',
  'clinic',
  'restaurant',
  'services',
  'general',
] as const;
export type TradeKey = (typeof TRADE_KEYS)[number];

export const MAX_MODULES = 6;

// ---------- What modules keep track of ----------

const ORDERS: Concept = ['customer orders', /\b(?:orders?|sales|bookings?)\b/i];
const PRODUCTS: Concept = ['products', /\b(?:products?|items?|catalog(?:ue)?|range)\b/i];
const PRICES: Concept = ['price lists', /\b(?:pric\w*|rates?|mrp)\b/i];
const STOCK: Concept = ['stock', /\b(?:stocks?|inventory|godown|warehouse)\b/i];
const PURCHASES: Concept = ['purchases', /\b(?:purchas\w*|procurement|buying)\b/i];
const SUPPLIERS: Concept = ['suppliers', /\b(?:suppliers?|vendors?)\b/i];
const DISPATCH: Concept = ['dispatch', /\b(?:dispatch\w*|deliver\w*|shipments?|shipping|challans?)\b/i];
const CUSTOMERS: Concept = [
  'customers',
  /\b(?:customers?|clients?|part(?:y|ies)|retailers?|dealers?|buyers?|shopkeepers?)\b/i,
];
const DUES: Concept = [
  'payments due',
  /\b(?:dues?|outstanding|payments?|ledgers?|receivables?|credit|udha+r\w*|balance|hisaa?b|khata|accounts?)\b/i,
];
const BILLS: Concept = ['bills', /\b(?:bill\w*|invoic\w*|receipts?)\b/i];
const QUOTES: Concept = ['quotations', /\b(?:quot\w*|estimates?|enquir\w*|inquir\w*)\b/i];
const JOB_WORDS = /\b(?:jobs?|work orders?|orders?|tickets?|repairs?)\b/i;

// ---------- Modules several trades share ----------

const orders: ModuleGuide = {
  name: 'Orders',
  icon: 'cart',
  purpose: 'Every customer order from the moment it is taken until it is delivered.',
  covers: [ORDERS],
  action: 'New order',
  fields: ['Order', 'Customer', 'Item', 'Amount', 'Date', 'Status'],
  stages: ['New', 'Packed', 'Dispatched', 'Delivered'],
  rows: [
    'SO-1046 | Ramesh P. | {p1} | {c} 24,500 | 16 Dec | New',
    'SO-1045 | Kiran S. | {p2} | {c} 18,200 | 16 Dec | New',
    'SO-1044 | Customer 3 | {p3} | {c} 9,750 | 15 Dec | Packed',
    'SO-1043 | Mahesh V. | {p1} | {c} 31,000 | 14 Dec | Dispatched',
    'SO-1042 | Customer 5 | {p2} | {c} 12,400 | 13 Dec | Delivered',
  ],
};
const stock: ModuleGuide = {
  name: 'Stock',
  icon: 'boxes',
  purpose: 'How much of each item is left and what has to be reordered.',
  covers: [STOCK],
  action: 'Add stock',
  fields: ['Item', 'In stock', 'Reorder at', 'Last received', 'Status'],
  stages: [],
  rows: [
    '{p1} | 420 | 150 | 14 Dec | In stock',
    '{p2} | 85 | 100 | 6 Dec | Low',
    '{p3} | 260 | 120 | 11 Dec | In stock',
    'Other items | 0 | 40 | 24 Nov | Out of stock',
  ],
};
const purchases: ModuleGuide = {
  name: 'Purchases',
  icon: 'clipboard',
  purpose: 'What was ordered from each supplier, what has arrived and what is still to be paid.',
  covers: [PURCHASES, SUPPLIERS],
  action: 'New purchase',
  fields: ['Purchase no.', 'Supplier', 'Item', 'Amount', 'Expected', 'Status'],
  stages: ['Ordered', 'Received', 'Paid'],
  rows: [
    'PO-318 | Supplier 1 | {p1} | {c} 64,000 | 19 Dec | Ordered',
    'PO-317 | Supplier 2 | {p2} | {c} 41,500 | 16 Dec | Received',
    'PO-316 | Supplier 1 | {p3} | {c} 28,900 | 12 Dec | Received',
    'PO-315 | Supplier 3 | {p1} | {c} 52,300 | 8 Dec | Paid',
  ],
};
const dispatch: ModuleGuide = {
  name: 'Dispatch',
  icon: 'truck',
  purpose: 'What leaves today, with which vehicle, and what has reached the customer.',
  covers: [DISPATCH],
  action: 'New dispatch',
  fields: ['Challan', 'Order', 'Customer', 'Vehicle', 'Date', 'Status'],
  stages: ['To pack', 'Loaded', 'On the way', 'Delivered'],
  rows: [
    'DC-512 | SO-1045 | Kiran S. | Vehicle 1 | 17 Dec | To pack',
    'DC-511 | SO-1044 | Customer 3 | Vehicle 2 | 17 Dec | Loaded',
    'DC-510 | SO-1043 | Mahesh V. | Vehicle 1 | 16 Dec | On the way',
    'DC-509 | SO-1042 | Customer 5 | Vehicle 2 | 15 Dec | Delivered',
  ],
};
const customersAndDues: ModuleGuide = {
  name: 'Customers and Dues',
  icon: 'users',
  purpose: 'Every customer, what they buy and the payments still to come in.',
  covers: [CUSTOMERS, DUES],
  action: 'Record payment',
  fields: ['Customer', 'Area', 'Last order', 'Balance due', 'Due date', 'Status'],
  stages: [],
  rows: [
    'Ramesh P. | Main market | 12 Dec | {c} 18,400 | 20 Dec | Pending',
    'Kiran S. | Station road | 10 Dec | {c} 0 | - | Paid',
    'Mahesh V. | Ring road | 28 Nov | {c} 32,750 | 5 Dec | Overdue',
    'Customer 4 | East zone | 14 Dec | {c} 9,200 | 28 Dec | Pending',
    'Customer 5 | West zone | 11 Dec | {c} 0 | - | Paid',
  ],
};
const billsAndPayments: ModuleGuide = {
  name: 'Bills and Payments',
  icon: 'receipt',
  purpose: 'Every bill, how it was paid and what is still due.',
  covers: [BILLS, DUES],
  action: 'New bill',
  fields: ['Bill', 'Customer', 'Amount', 'Paid by', 'Date', 'Status'],
  stages: [],
  rows: [
    'B-2208 | Ramesh P. | {c} 1,450 | UPI | 16 Dec | Paid',
    'B-2207 | Kiran S. | {c} 2,300 | Cash | 16 Dec | Paid',
    'B-2206 | Customer 3 | {c} 980 | - | 15 Dec | Pending',
    'B-2205 | Mahesh V. | {c} 3,600 | Card | 15 Dec | Paid',
  ],
};

/** A dairy that does not buy milk from farmers. */
const OWN_MILK =
  /\b(?:own (?:cows?|buffalo\w*|cattle|farm)|(?:do not|don't|never) (?:collect|buy) milk|sells? packed milk)\b/i;

// ---------- The catalogue ----------

export const TRADE_MODULES: Record<TradeKey, { label: string; modules: readonly ModuleGuide[] }> = {
  wholesale: {
    label: 'Wholesale and distribution',
    modules: [
      orders,
      {
        name: 'Products and Prices',
        icon: 'tag',
        purpose: 'The full product list with wholesale rates for each kind of customer.',
        covers: [PRODUCTS, PRICES],
        action: 'Add product',
        fields: ['Product', 'Pack', 'Wholesale rate', 'Bulk rate', 'Status'],
        stages: [],
        rows: [
          '{p1} | Carton of 12 | {c} 1,180 | {c} 1,120 | Active',
          '{p2} | Carton of 24 | {c} 2,040 | {c} 1,960 | Active',
          '{p3} | Bag of 25 | {c} 1,650 | {c} 1,590 | Active',
          'Other items | Loose | {c} 85 | {c} 79 | Inactive',
        ],
      },
      stock,
      purchases,
      dispatch,
      customersAndDues,
    ],
  },
  retail: {
    label: 'Retail shop',
    modules: [
      {
        ...billsAndPayments,
        name: 'Billing',
        purpose: 'Every sale at the counter, how it was paid and what is still due.',
        covers: [['billing and sales', /\b(?:bill\w*|invoic\w*|sales?|orders?|pos|counter)\b/i]],
      },
      {
        name: 'Products',
        icon: 'tag',
        purpose: 'The items the shop sells, with their selling price.',
        covers: [PRODUCTS, PRICES],
        action: 'Add product',
        fields: ['Product', 'Category', 'Cost', 'Selling price', 'Status'],
        stages: [],
        rows: [
          '{p1} | Category A | {c} 420 | {c} 520 | Active',
          '{p2} | Category A | {c} 780 | {c} 950 | Active',
          '{p3} | Category B | {c} 150 | {c} 199 | Active',
          'Other items | Category C | {c} 90 | {c} 120 | Inactive',
        ],
      },
      stock,
      purchases,
      customersAndDues,
    ],
  },
  machining: {
    label: 'CNC, VMC and machining job work',
    modules: [
      {
        name: 'Job Cards',
        icon: 'clipboard',
        purpose: 'Every job from the drawing to dispatch, with its quantity and due date.',
        covers: [['job cards', JOB_WORDS]],
        action: 'New job card',
        fields: ['Job', 'Client', 'Part', 'Quantity', 'Due', 'Status'],
        stages: ['Drawing', 'Setup', 'Machining', 'Inspection', 'Ready'],
        rows: [
          'JC-1046 | Client 1 | {p1} | 200 | 24 Dec | Drawing',
          'JC-1045 | Client 2 | {p2} | 50 | 22 Dec | Setup',
          'JC-1044 | Client 1 | {p3} | 500 | 21 Dec | Machining',
          'JC-1043 | Client 3 | {p1} | 120 | 18 Dec | Inspection',
          'JC-1042 | Client 4 | {p2} | 80 | 17 Dec | Ready',
        ],
      },
      {
        name: 'Machines',
        icon: 'cpu',
        purpose: 'Which machine runs which job, when it is free and its next service.',
        covers: [['machines', /\b(?:machines?|vmc|cnc|lathes?|equipment)\b/i]],
        action: 'Plan machine',
        fields: ['Machine', 'Current job', 'Operator', 'Free from', 'Next service', 'Status'],
        stages: [],
        rows: [
          'Machine 1 | JC-1044 | Ramesh P. | 19 Dec | 4 Jan | Running',
          'Machine 2 | JC-1045 | Kiran S. | 18 Dec | 22 Dec | Setup',
          'Machine 3 | - | - | Today | 10 Jan | Idle',
          'Machine 4 | - | Mahesh V. | 20 Dec | Today | Under service',
        ],
      },
      {
        name: 'Clients and Quotes',
        icon: 'file',
        purpose: 'Enquiries and quotations for each client, and which ones became a job.',
        covers: [QUOTES, CUSTOMERS],
        action: 'New quotation',
        fields: ['Quotation', 'Client', 'Part', 'Amount', 'Date', 'Status'],
        stages: ['Enquiry', 'Sent', 'Approved', 'Job started'],
        rows: [
          'QT-228 | Client 5 | {p1} | {c} 48,000 | 16 Dec | Enquiry',
          'QT-227 | Client 2 | {p2} | {c} 36,500 | 15 Dec | Sent',
          'QT-226 | Client 1 | {p3} | {c} 92,000 | 13 Dec | Approved',
          'QT-225 | Client 3 | {p1} | {c} 27,400 | 11 Dec | Job started',
        ],
      },
      {
        name: 'Raw Material',
        icon: 'package',
        purpose: 'Material and tools in stock, what each job uses and what to buy.',
        covers: [
          ['raw material and tools', /\b(?:materials?|stocks?|inventory|stores?|tools?)\b/i],
          PURCHASES,
          SUPPLIERS,
        ],
        action: 'Add material',
        fields: ['Material', 'Size', 'In stock', 'Reorder at', 'Supplier', 'Status'],
        stages: [],
        rows: [
          'Steel bar | 50 mm | 340 kg | 150 kg | Supplier 1 | In stock',
          'Aluminium block | 100 mm | 60 kg | 80 kg | Supplier 2 | Low',
          'Brass rod | 25 mm | 95 kg | 40 kg | Supplier 1 | In stock',
          'Cutting inserts | - | 12 pcs | 20 pcs | Supplier 3 | Low',
        ],
      },
      {
        name: 'Inspection',
        icon: 'check',
        purpose: 'Checks on each job: accepted, rework and rejected pieces.',
        covers: [['quality checks', /\b(?:inspect\w*|quality|qc|rejections?|rework)\b/i]],
        action: 'New inspection',
        fields: ['Report', 'Job', 'Checked', 'Accepted', 'Rework', 'Status'],
        stages: [],
        rows: [
          'IR-84 | JC-1043 | 120 | 116 | 4 | In progress',
          'IR-83 | JC-1042 | 80 | 80 | 0 | Done',
          'IR-82 | JC-1041 | 250 | 244 | 6 | Done',
          'IR-81 | JC-1040 | 60 | 60 | 0 | Done',
        ],
      },
      {
        ...dispatch,
        name: 'Dispatch and Bills',
        purpose: 'Finished jobs sent to clients, with the bill and the payment for each.',
        covers: [DISPATCH, BILLS, DUES],
        fields: ['Challan', 'Job', 'Client', 'Bill amount', 'Date', 'Status'],
        stages: ['Ready', 'Dispatched', 'Billed', 'Paid'],
        rows: [
          'DC-512 | JC-1042 | Client 4 | {c} 38,400 | 17 Dec | Ready',
          'DC-511 | JC-1041 | Client 1 | {c} 86,000 | 16 Dec | Dispatched',
          'DC-510 | JC-1040 | Client 3 | {c} 24,600 | 14 Dec | Billed',
          'DC-509 | JC-1039 | Client 2 | {c} 51,200 | 9 Dec | Paid',
        ],
      },
    ],
  },
  manufacturing: {
    label: 'Manufacturing',
    modules: [
      orders,
      {
        name: 'Production',
        icon: 'factory',
        purpose: 'Batches planned and running, with what was planned and what was made.',
        covers: [
          ['production batches', /\b(?:production|batch\w*|manufactur\w*|job cards?|work orders?)\b/i],
        ],
        action: 'New batch',
        fields: ['Batch', 'Product', 'Planned', 'Made', 'Date', 'Status'],
        stages: ['Planned', 'In production', 'Checking', 'Finished'],
        rows: [
          'B-346 | {p1} | 500 | 0 | 18 Dec | Planned',
          'B-345 | {p2} | 400 | 260 | 17 Dec | In production',
          'B-344 | {p3} | 300 | 298 | 16 Dec | Checking',
          'B-343 | {p1} | 500 | 492 | 15 Dec | Finished',
        ],
      },
      {
        name: 'Raw Material',
        icon: 'package',
        purpose: 'Material in stock, what production uses and what to buy from whom.',
        covers: [['raw material', /\b(?:materials?|ingredients?)\b/i], PURCHASES, SUPPLIERS],
        action: 'Add material',
        fields: ['Material', 'In stock', 'Reorder at', 'Supplier', 'Last bought', 'Status'],
        stages: [],
        rows: [
          'Material A | 640 kg | 300 kg | Supplier 1 | 12 Dec | In stock',
          'Material B | 110 kg | 150 kg | Supplier 2 | 2 Dec | Low',
          'Material C | 380 kg | 200 kg | Supplier 1 | 9 Dec | In stock',
          'Packing material | 900 pcs | 500 pcs | Supplier 3 | 5 Dec | In stock',
        ],
      },
      { ...stock, name: 'Finished Stock', purpose: 'Finished goods ready to sell, by product.' },
      dispatch,
      customersAndDues,
    ],
  },
  transport: {
    label: 'Transport and logistics',
    modules: [
      {
        name: 'Trips',
        icon: 'route',
        purpose: 'Every booking and trip, with its route, vehicle and where it is now.',
        covers: [
          ['trips and bookings', /\b(?:trips?|bookings?|orders?|consignments?|shipments?|loads?|lr)\b/i],
        ],
        action: 'New trip',
        fields: ['Trip', 'Route', 'Client', 'Vehicle', 'Date', 'Status'],
        stages: ['Booked', 'Loaded', 'On the way', 'Delivered'],
        rows: [
          'TR-618 | City A to City B | Client 1 | Vehicle 1 | 18 Dec | Booked',
          'TR-617 | City B to City C | Client 2 | Vehicle 3 | 17 Dec | Loaded',
          'TR-616 | City A to City D | Client 1 | Vehicle 2 | 16 Dec | On the way',
          'TR-615 | City C to City A | Client 3 | Vehicle 1 | 15 Dec | Delivered',
        ],
      },
      {
        name: 'Vehicles',
        icon: 'truck',
        purpose: 'Each vehicle with its papers, service dates and driver.',
        covers: [['vehicles', /\b(?:vehicles?|fleet|trucks?|tempos?)\b/i]],
        action: 'Add vehicle',
        fields: ['Vehicle', 'Type', 'Driver', 'Next service', 'Insurance until', 'Status'],
        stages: [],
        rows: [
          'Vehicle 1 | Truck | Ramesh P. | 4 Jan | 18 Mar | Active',
          'Vehicle 2 | Truck | Kiran S. | 22 Dec | 2 Feb | On trip',
          'Vehicle 3 | Tempo | Mahesh V. | 11 Jan | 9 May | Active',
          'Vehicle 4 | Tempo | - | Today | 27 Dec | Under service',
        ],
      },
      {
        name: 'Drivers',
        icon: 'user',
        purpose: 'Drivers with their licence, their trips and the advances given to them.',
        covers: [['drivers', /\b(?:drivers?|crew|staff)\b/i]],
        action: 'Add driver',
        fields: ['Driver', 'Vehicle', 'Trips this month', 'Advance', 'Licence until', 'Status'],
        stages: [],
        rows: [
          'Ramesh P. | Vehicle 1 | 12 | {c} 3,000 | 14 Aug | Active',
          'Kiran S. | Vehicle 2 | 10 | {c} 5,000 | 2 Jun | On trip',
          'Mahesh V. | Vehicle 3 | 14 | {c} 0 | 30 Jan | Active',
          'Suresh D. | - | 6 | {c} 1,500 | 19 Oct | On leave',
        ],
      },
      {
        name: 'Trip Expenses',
        icon: 'wallet',
        purpose: 'Diesel, toll and repairs for each trip, to see what it really earned.',
        covers: [['trip expenses', /\b(?:expens\w*|fuel|diesel|tolls?|costs?|kharch\w*)\b/i]],
        action: 'Add expense',
        fields: ['Trip', 'Vehicle', 'Diesel', 'Toll', 'Other', 'Status'],
        stages: [],
        rows: [
          'TR-616 | Vehicle 2 | {c} 8,400 | {c} 1,250 | {c} 600 | Pending',
          'TR-615 | Vehicle 1 | {c} 6,900 | {c} 980 | {c} 0 | Approved',
          'TR-614 | Vehicle 3 | {c} 3,200 | {c} 420 | {c} 1,800 | Approved',
          'TR-613 | Vehicle 1 | {c} 7,100 | {c} 980 | {c} 350 | Approved',
        ],
      },
      {
        ...billsAndPayments,
        name: 'Freight Bills',
        purpose: 'Freight billed for each trip and the payments still to come in.',
        covers: [['freight bills', /\b(?:bill\w*|invoic\w*|freight)\b/i], DUES],
        fields: ['Bill', 'Client', 'Trip', 'Freight', 'Due date', 'Status'],
        rows: [
          'FB-408 | Client 3 | TR-615 | {c} 28,000 | 30 Dec | Pending',
          'FB-407 | Client 1 | TR-614 | {c} 14,500 | 24 Dec | Pending',
          'FB-406 | Client 2 | TR-613 | {c} 26,000 | 10 Dec | Overdue',
          'FB-405 | Client 1 | TR-612 | {c} 31,200 | 8 Dec | Paid',
        ],
      },
      {
        ...customersAndDues,
        name: 'Clients',
        purpose: 'Clients, when they last booked and what they still have to pay.',
        covers: [CUSTOMERS],
      },
    ],
  },
  dairy: {
    label: 'Dairy',
    modules: [
      {
        name: 'Milk Collection',
        icon: 'droplet',
        purpose: 'Milk brought in each morning and evening, with fat, litres and rate.',
        covers: [['milk collection', /\b(?:milk (?:collect\w*|entry|received|intake)|collection)\b/i]],
        action: 'Record collection',
        fields: ['Farmer', 'Shift', 'Litres', 'Fat %', 'Rate', 'Amount'],
        stages: [],
        rows: [
          'Ramesh P. | Morning | 12.5 | 6.2 | {c} 46 | {c} 575',
          'Kiran S. | Morning | 8.0 | 4.1 | {c} 36 | {c} 288',
          'Mahesh V. | Evening | 15.0 | 6.5 | {c} 48 | {c} 720',
          'Suresh D. | Evening | 6.5 | 4.4 | {c} 38 | {c} 247',
        ],
        notIf: OWN_MILK,
      },
      {
        name: 'Farmers',
        icon: 'users',
        purpose: 'Each farmer with the milk given and the payment due for the period.',
        covers: [['farmers and their payments', /\b(?:farmers?|milk suppliers?|producers?|members?)\b/i]],
        action: 'Add farmer',
        fields: ['Farmer', 'Village', 'Litres this period', 'Amount due', 'Pay on', 'Status'],
        stages: [],
        rows: [
          'Ramesh P. | Village A | 126 | {c} 5,796 | 21 Dec | Pending',
          'Kiran S. | Village A | 82 | {c} 2,952 | 21 Dec | Pending',
          'Mahesh V. | Village B | 148 | {c} 7,104 | 11 Dec | Paid',
          'Suresh D. | Village C | 67 | {c} 2,546 | 11 Dec | Paid',
        ],
        notIf: OWN_MILK,
      },
      orders,
      {
        ...stock,
        name: 'Products and Stock',
        purpose: 'Milk and milk products made, in stock and running low.',
        covers: [PRODUCTS, STOCK],
      },
      {
        ...dispatch,
        name: 'Delivery Routes',
        icon: 'route',
        purpose: 'Daily delivery rounds, who drives them and what has been delivered.',
        covers: [['deliveries', /\b(?:deliver\w*|routes?|dispatch\w*)\b/i]],
        action: 'New route',
        fields: ['Route', 'Delivery person', 'Stops', 'Litres', 'Time', 'Status'],
        stages: ['To load', 'On the way', 'Delivered'],
        rows: [
          'Route 1 | Ramesh P. | 42 | 118 | 5:30 am | Delivered',
          'Route 2 | Kiran S. | 36 | 94 | 6:00 am | On the way',
          'Route 3 | Mahesh V. | 28 | 71 | 6:15 am | On the way',
          'Evening round | Suresh D. | 31 | 80 | 5:00 pm | To load',
        ],
      },
      customersAndDues,
    ],
  },
  clinic: {
    label: 'Clinic',
    modules: [
      {
        name: 'Appointments',
        icon: 'calendar',
        purpose: 'Bookings for the day and the week, and who is waiting now.',
        covers: [['appointments', /\b(?:appointments?|bookings?|queue|tokens?)\b/i]],
        action: 'New appointment',
        fields: ['Time', 'Patient', 'Doctor', 'Reason', 'Fee', 'Status'],
        stages: ['Booked', 'Waiting', 'With doctor', 'Done'],
        rows: [
          '11:30 am | Ramesh P. | Doctor 1 | Consultation | {c} 400 | Booked',
          '11:15 am | Kiran S. | Doctor 1 | Follow-up | {c} 200 | Waiting',
          '11:00 am | Mahesh V. | Doctor 2 | Consultation | {c} 400 | With doctor',
          '10:45 am | Suresh D. | Doctor 1 | Follow-up | {c} 200 | Done',
        ],
      },
      {
        name: 'Patients',
        icon: 'users',
        purpose: 'Patient records with their past visits and next follow-up.',
        covers: [['patients', /\bpatients?\b/i]],
        action: 'Add patient',
        fields: ['Patient', 'Age', 'Last visit', 'Visits', 'Follow-up', 'Status'],
        stages: [],
        rows: [
          'Ramesh P. | 46 | 9 Dec | 4 | 23 Dec | Active',
          'Kiran S. | 31 | 12 Dec | 2 | 19 Dec | Active',
          'Mahesh V. | 58 | 4 Dec | 7 | 4 Jan | Active',
          'Suresh D. | 24 | 18 Oct | 1 | - | Inactive',
        ],
      },
      {
        name: 'Visits',
        icon: 'clipboard',
        purpose: 'Notes, treatment and prescription of each visit.',
        covers: [
          [
            'visits and prescriptions',
            /\b(?:visits?|prescriptions?|treatments?|consultations?|opd|case papers?)\b/i,
          ],
        ],
        action: 'New visit',
        fields: ['Date', 'Patient', 'Doctor', 'Treatment', 'Follow-up', 'Status'],
        stages: [],
        rows: [
          '16 Dec | Suresh D. | Doctor 1 | Consultation | 30 Dec | Done',
          '16 Dec | Mahesh V. | Doctor 2 | Consultation | 4 Jan | In progress',
          '15 Dec | Kiran S. | Doctor 1 | Follow-up | 19 Dec | Done',
          '15 Dec | Ramesh P. | Doctor 1 | Consultation | 23 Dec | Done',
        ],
      },
      {
        ...billsAndPayments,
        purpose: 'Fees of each visit, how they were paid and what is still due.',
        covers: [['bills and fees', /\b(?:bill\w*|invoic\w*|fees?|payments?)\b/i]],
        fields: ['Bill', 'Patient', 'Amount', 'Paid by', 'Date', 'Status'],
      },
      {
        ...stock,
        name: 'Medicines',
        icon: 'package',
        purpose: 'Medicines in stock, what runs low and what expires soon.',
        covers: [['medicine stock', /\b(?:medicines?|pharmacy|stock|inventory)\b/i]],
        action: 'Add medicine',
        fields: ['Medicine', 'In stock', 'Reorder at', 'Expiry', 'Status'],
        rows: [
          'Medicine A | 240 | 100 | Aug | In stock',
          'Medicine B | 35 | 60 | May | Low',
          'Medicine C | 120 | 50 | Jan | Expiring',
          'Dressing kit | 48 | 20 | - | In stock',
        ],
        onlyIf: /\b(?:medicines?|pharmacy|dispensary|medical store|drugs?)\b/i,
      },
    ],
  },
  restaurant: {
    label: 'Restaurant and food',
    modules: [
      {
        ...orders,
        purpose: 'Every order, from the moment it is taken until it is served or handed over.',
        fields: ['Order', 'Customer', 'Item', 'Amount', 'Time', 'Status'],
        stages: ['New', 'Cooking', 'Ready', 'Served'],
        rows: [
          'K-284 | Ramesh P. | {p1} | {c} 480 | 1:20 pm | New',
          'K-283 | Kiran S. | {p2} | {c} 760 | 1:15 pm | Cooking',
          'K-282 | Customer 3 | {p3} | {c} 320 | 1:10 pm | Ready',
          'K-281 | Mahesh V. | {p1} | {c} 1,140 | 12:55 pm | Served',
        ],
      },
      {
        name: 'Tables',
        icon: 'utensils',
        purpose: 'Which tables are free, taken or reserved.',
        covers: [['tables and reservations', /\b(?:tables?|reservations?|seating)\b/i]],
        action: 'New reservation',
        fields: ['Table', 'Seats', 'Guest', 'Time', 'Status'],
        stages: [],
        rows: [
          'Table 1 | 2 | - | - | Free',
          'Table 2 | 4 | Walk-in | 12:50 pm | Occupied',
          'Table 4 | 4 | Walk-in | 1:15 pm | Occupied',
          'Table 6 | 8 | Ramesh P. | 8:00 pm | Reserved',
        ],
        notIf:
          /\b(?:cloud kitchen|cater\w*|tiffin|bakery|(?:only|just) (?:takeaway|take-away|parcel|delivery)|(?:takeaway|take-away|parcel|delivery) only|no (?:seating|dine[- ]in))\b/i,
      },
      {
        name: 'Menu',
        icon: 'book',
        purpose: 'Dishes with their price, and what is available today.',
        covers: [['menu', /\b(?:menu|dishes|items?|products?|recipes?)\b/i]],
        action: 'Add dish',
        fields: ['Dish', 'Category', 'Price', 'Sold today', 'Status'],
        stages: [],
        rows: [
          '{p1} | Main | {c} 240 | 38 | Available',
          '{p2} | Main | {c} 190 | 26 | Available',
          '{p3} | Sides | {c} 120 | 41 | Available',
          'Special of the day | Main | {c} 280 | 12 | Sold out',
        ],
      },
      {
        ...stock,
        name: 'Kitchen Stock',
        purpose: 'Ingredients left in the kitchen and what to buy today.',
        covers: [['kitchen stock', /\b(?:stock|inventory|ingredients?|materials?)\b/i]],
        rows: [
          'Flour | 42 kg | 20 kg | 14 Dec | In stock',
          'Cooking oil | 9 L | 15 L | 10 Dec | Low',
          'Vegetables | 18 kg | 10 kg | Today | In stock',
          'Spices | 3 kg | 5 kg | Yesterday | Low',
        ],
      },
      {
        ...purchases,
        rows: [
          'PO-118 | Supplier 1 | Vegetables | {c} 2,400 | Today | Ordered',
          'PO-117 | Supplier 2 | Flour and grains | {c} 6,800 | 16 Dec | Received',
          'PO-116 | Supplier 3 | Cooking oil | {c} 4,200 | 14 Dec | Received',
          'PO-115 | Supplier 1 | Vegetables | {c} 2,150 | 13 Dec | Paid',
        ],
      },
      billsAndPayments,
    ],
  },
  services: {
    label: 'Services and repair',
    modules: [
      {
        name: 'Jobs',
        icon: 'wrench',
        purpose: 'Every job from the request to handover, with who is working on it.',
        covers: [['jobs', JOB_WORDS]],
        action: 'New job',
        fields: ['Job', 'Customer', 'Work', 'Assigned to', 'Due', 'Status'],
        stages: ['New', 'In progress', 'Ready', 'Closed'],
        rows: [
          'J-726 | Ramesh P. | {p1} | Kiran S. | 18 Dec | New',
          'J-725 | Customer 2 | {p2} | Mahesh V. | 17 Dec | In progress',
          'J-724 | Customer 3 | {p1} | Kiran S. | 17 Dec | Ready',
          'J-723 | Suresh D. | {p3} | Mahesh V. | 15 Dec | Closed',
        ],
      },
      {
        name: 'Schedule',
        icon: 'calendar',
        purpose: 'Visits and bookings planned for the week.',
        covers: [['visits and bookings', /\b(?:schedul\w*|visits?|bookings?|appointments?|calendar)\b/i]],
        action: 'Plan visit',
        fields: ['Date', 'Time', 'Customer', 'Work', 'Assigned to', 'Status'],
        stages: [],
        rows: [
          '17 Dec | 10:00 am | Ramesh P. | {p1} | Kiran S. | Confirmed',
          '17 Dec | 2:30 pm | Customer 2 | {p2} | Mahesh V. | Confirmed',
          '18 Dec | 11:00 am | Customer 3 | {p3} | Kiran S. | Pending',
          '19 Dec | 4:00 pm | Suresh D. | {p1} | Mahesh V. | Pending',
        ],
      },
      {
        ...customersAndDues,
        name: 'Customers',
        purpose: 'Customers with their last job and anything still to be paid.',
        covers: [CUSTOMERS],
        action: 'Add customer',
      },
      {
        ...billsAndPayments,
        name: 'Quotes and Bills',
        purpose: 'Estimates, bills and payments for each job.',
        covers: [BILLS, QUOTES, DUES],
      },
      {
        name: 'Team',
        icon: 'user',
        purpose: 'Who is working today and how many jobs each person has.',
        covers: [
          [
            'technicians and staff',
            /\b(?:team|staff|technicians?|mechanics?|workers?|employees?|attendance)\b/i,
          ],
        ],
        action: 'Add person',
        fields: ['Name', 'Role', 'Open jobs', 'Done this week', 'Status'],
        stages: [],
        rows: [
          'Kiran S. | Technician | 3 | 11 | Active',
          'Mahesh V. | Technician | 2 | 9 | Active',
          'Suresh D. | Helper | 1 | 6 | On leave',
        ],
      },
      {
        ...stock,
        name: 'Spare Parts',
        icon: 'package',
        purpose: 'Parts in stock, what each job uses and what to reorder.',
        covers: [['spare parts', /\b(?:parts?|spares?|stock|inventory|materials?)\b/i]],
        rows: [
          'Part A | 24 | 10 | 12 Dec | In stock',
          'Part B | 4 | 8 | 2 Dec | Low',
          'Part C | 16 | 6 | 9 Dec | In stock',
          'Part D | 0 | 5 | 20 Nov | Out of stock',
        ],
        onlyIf:
          /\b(?:repair\w*|parts?|spares?|garage|servicing|maintenance|installation|service cent(?:re|er))\b/i,
      },
    ],
  },
  general: {
    label: 'Small business',
    modules: [
      { ...orders, covers: [['orders or jobs', /\b(?:orders?|jobs?|sales|bookings?|work)\b/i]] },
      {
        ...customersAndDues,
        covers: [['customers', /\b(?:customers?|clients?|students?|members?|part(?:y|ies))\b/i], DUES],
      },
      {
        name: 'Products and Services',
        icon: 'tag',
        purpose: 'What the business offers, with its price.',
        covers: [['products or services', /\b(?:products?|services?|items?|courses?|packages?|stock)\b/i]],
        action: 'Add item',
        fields: ['Name', 'Category', 'Price', 'Sold this month', 'Status'],
        stages: [],
        rows: [
          '{p1} | Category A | {c} 520 | 46 | Active',
          '{p2} | Category A | {c} 950 | 31 | Active',
          '{p3} | Category B | {c} 199 | 64 | Active',
        ],
      },
      billsAndPayments,
    ],
  },
};

// ---------- Which trade it is ----------

const MAKES = /\b(?:manufactur\w*|mak(?:e|es|ing|er|ers)|produc(?:e|es|er|ers|ing|tion)|factory)\b/i;
const TRADE_WORDS: [TradeKey, RegExp][] = [
  // "holesale" and "holeshale": typed answers are kept as people spell them
  [
    'wholesale',
    /\b(?:w?hole?[\s-]?sh?al\w*|w?hole?[\s-]?sellers?|distribut\w*|stockists?|bulk suppliers?)\b/i,
  ],
  ['transport', LOGISTICS],
  // Narrower than the website's own test: a shop for sewing machines is no machine shop.
  ['machining', /\b(?:cnc|vmc|machining|machined|lathes?|milling|fabricat\w*|engineering works?)\b/i],
  [
    'clinic',
    /\b(?:clinics?|hospitals?|doctors?|dentists?|dental|physiotherap\w*|ayurved\w* treatments?|patholog\w*)\b/i,
  ],
  [
    'restaurant',
    /\b(?:restaurants?|cafes?|cafés?|cater(?:ing|ers?)|tiffins?|dhabas?|cloud kitchen|fast food|food (?:stall|truck|court)|eatery|bakery)\b/i,
  ],
  ['dairy', /\b(?:dairy|dairies|milk)\b/i],
  ['manufacturing', /\b(?:manufactur\w*|factory|factories|production unit)\b/i],
  [
    'services',
    /\b(?:garages?|repair\w*|servicing|maintenance|plumb\w*|electricians?|cleaning|pest control|installation)\b/i,
  ],
  [
    'retail',
    /\b(?:retail\w*|shops?|stores?|showrooms?|kirana|grocery|groceries|supermarkets?|boutiques?)\b/i,
  ],
];

/**
 * What a text says the business itself is: without what it denies and without whom it works for
 * ("supplies packing material to restaurants" is not a restaurant).
 */
const itself = (s: string) =>
  s
    .replace(/\b(?:not(?! only)|never|don't|doesn't|no)\b[^.,;]*/gi, ' ')
    .replace(/\b(?:to|for)\b.*?(?=\bw?hole?[\s-]?sh?ale\b|[.,;]|$)/gi, ' ')
    .replace(/\bmedical stores?\b/gi, 'shop')
    .replace(/\bmachine shops?\b/gi, 'machining');

/** The trades one text names, after settling the pairs that commonly appear together. */
function tradesIn(text: string): TradeKey[] {
  const own = itself(text);
  const found = new Set(TRADE_WORDS.filter(([, re]) => re.test(own)).map(([k]) => k));
  const drop = (...keys: TradeKey[]) => keys.forEach((k) => found.delete(k));
  if (found.has('wholesale')) {
    drop('retail', 'services');
    // Someone who makes or collects the goods and also sells them wholesale is that trade; someone
    // who only deals in them ("wholesale of CNC tools", "milk distributor") is a wholesaler.
    const others = found.size > 1;
    if (others && (MAKES.test(own) || /\b(?:job work|collects?|from (?:\w+ )?farmers)\b/i.test(own)))
      drop('wholesale');
    else drop('machining', 'dairy', 'restaurant', 'manufacturing', 'transport', 'clinic');
  }
  // A general word beside the trade itself: "CNC manufacturing", "dairy shop"
  if (found.has('machining')) drop('manufacturing');
  if (found.has('dairy')) drop('manufacturing', 'retail');
  for (const k of ['transport', 'clinic', 'restaurant', 'manufacturing'] as const)
    if (found.has(k)) drop('services', 'retail');
  // "Makes wafers and namkeen", with no other word for the trade
  if (!found.size && FOOD.test(own) && MAKES.test(own)) found.add('manufacturing');
  return [...found];
}

/** The trade, from what the owner said it is. "general" when nothing, or more than one, fits. */
export function detectTrade(facts: FactText[]): TradeKey {
  const of = (field: string) => facts.filter((f) => f.field === field).map((f) => f.value);
  const industry = of('industry');
  const core = tradesIn([...industry, ...of('description')].join('. '));
  if (core.length === 1) return core[0]!;
  if (core.length > 1) {
    // The trade the owner named decides between several words in the description.
    const named = tradesIn(industry.join('. '));
    return named.length === 1 ? named[0]! : 'general';
  }
  // Nothing in the description: only when at least two offers show the same trade.
  const offers = of('products_services').map(tradesIn);
  const hits = TRADE_KEYS.filter((k) => offers.filter((o) => o.includes(k)).length >= 2);
  return hits.length === 1 ? hits[0]! : 'general';
}

// ---------- The guidance for one business ----------

export interface DemoGuide {
  trade: TradeKey;
  modules: ModuleGuide[];
}

/** "We do not keep stock.": only such a plain statement, never "we do not keep stock records". */
const ruledOut = (text: string, words: RegExp) =>
  [
    ...text.matchAll(
      /\b(?:do not|don't|does not|doesn't|never|no need (?:to|for|of))\s+(?:(?:do|need|want|keep|hold|have|offer|provide|use|carry|any|to|a|the)\s+){0,3}([a-z]+)\s*(?=[.,;]|$)/gi,
    ),
  ].some((m) => words.test(m[1]!));

/**
 * The modules this business normally needs: the trade's list without those that clearly do not fit
 * what the owner said, the ones the owner asked for first.
 */
export function guideFor(facts: FactText[], needs: { value: string; quote: string }[] = []): DemoGuide {
  const trade = detectTrade(facts);
  const said = facts.map((f) => f.value).join('. ');
  const needText = needs.map((n) => `${n.value}. ${n.quote}`).join('. ');
  const asked = (m: ModuleGuide) => m.covers.some(([, re]) => re.test(needText));
  const fits = (m: ModuleGuide) => {
    if (asked(m)) return true;
    if (m.onlyIf && !m.onlyIf.test(said)) return false;
    return !m.notIf?.test(said) && !ruledOut(said, m.covers[0]![1]);
  };
  const modules = TRADE_MODULES[trade].modules.filter(fits);
  return { trade, modules: [...modules.filter(asked), ...modules.filter((m) => !asked(m))] };
}

/** The guidance as the demo prompt gets it, without the sample rows. */
export const guideForPrompt = (guide: DemoGuide) => ({
  trade: TRADE_MODULES[guide.trade].label,
  modules: guide.modules.map((m) => ({
    name: m.name,
    covers: m.covers.map(([label]) => label),
    purpose: m.purpose,
    key_fields: m.fields,
    ...(m.stages.length ? { stages: m.stages } : {}),
  })),
});

// ---------- Checking the demo against it ----------

const RECORDS = new Set(['table', 'board', 'kanban', 'schedule', 'progress']);

/** Modules of the guide whose work nothing in the demo does, by menu name or by what a list shows. */
export function missingModules(app: Pick<DemoApp, 'modules'>, guide: DemoGuide): ModuleGuide[] {
  const names = app.modules.map((m) => m.name);
  const lists = app.modules.flatMap((m) => m.blocks.filter((b) => RECORDS.has(b.kind)).map((b) => b.title));
  return guide.modules.filter(
    (g) =>
      !g.covers.some(([, re]) => names.some((n) => re.test(n))) &&
      !lists.some((title) => g.covers[0]![1].test(title)),
  );
}

/** What is missing, in words the AI can act on if it is asked again anyway. */
export const missingNote = (m: ModuleGuide) =>
  `No module covers ${m.covers.map(([label]) => label).join(', ')}, which this trade normally needs ("${m.name}")`;

/** A missing module written in code, with sample rows like those the AI writes. */
export function moduleDraft(g: ModuleGuide, facts: FactText[], currency: string): ModuleDraft {
  const products = facts
    .filter((f) => f.field === 'products_services')
    .map((f) => f.value.replace(/\|/g, ' ').trim())
    .filter((p) => p.length <= 40 && p.split(/\s+/).length <= 4);
  const rows = g.rows.map((row) =>
    row
      .replace(/\{p(\d)\}/g, (_, n: string) => products[Number(n) - 1] ?? `Item ${'ABC'[Number(n) - 1]}`)
      .replaceAll('{c}', currency)
      .split(' | '),
  );
  const status = g.fields.indexOf('Status');
  const blocks: ModuleDraft['blocks'] = [
    {
      kind: 'table',
      title: 'Latest entries',
      columns: [...g.fields],
      rows: rows.map((r) => r.join(' | ')),
    },
  ];
  if (g.stages.length) {
    blocks.push({
      kind: 'kanban',
      title: `${g.name} by stage`,
      columns: [...g.stages],
      rows: rows.map((r) => `${r[status]} | ${r[0]} | ${r[1]}, ${r[2]}`),
    });
  }
  const type = (label: string, value: string) => {
    if (/^\d+ [A-Z][a-z]{2}$/.test(value)) return 'date';
    if (/^[\d.,]+$/.test(value)) return 'number';
    return /^(?:customer|client|supplier|vehicle|item|product|doctor|driver|farmer|category)$/i.test(label)
      ? 'select'
      : 'text';
  };
  blocks.push({
    kind: 'form',
    title: g.action,
    columns: [],
    rows: g.fields.flatMap((label, i) => {
      const value = rows[0]![i]!;
      return i === status || value === '-' ? [] : [`${label} | ${value} | ${type(label, value)}`];
    }),
  });
  return { name: g.name, icon: g.icon, summary: g.purpose, action: g.action, blocks };
}

/**
 * The answer with the trade's missing modules added while there is room. The modules the AI wrote
 * for what the owner asked are never replaced, moved or removed. Nothing is added when the trade is
 * not known: the general list is only a suggestion to the AI.
 */
export function fillMissing(
  draft: DemoAppDraft,
  app: DemoApp,
  guide: DemoGuide,
  facts: FactText[],
  currency: string,
): { draft: DemoAppDraft; notes: string[] } {
  const missing = missingModules(app, guide);
  const room = guide.trade === 'general' ? 0 : Math.max(0, MAX_MODULES - app.modules.length);
  const added = missing.slice(0, room);
  return {
    draft: { ...draft, modules: [...draft.modules, ...added.map((m) => moduleDraft(m, facts, currency))] },
    notes: missing.map((m) => `${missingNote(m)}: ${added.includes(m) ? 'added' : 'not added'}`),
  };
}
