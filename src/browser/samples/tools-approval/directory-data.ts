/** In-memory sample data for the IT-support and employee-directory scenarios. Read-only. */
export interface Ticket {
  id: string;
  priority: string;
  owner: string;
  status: string;
  summary: string;
}
export interface Employee {
  id: string;
  name: string;
  department: string;
  manager: string;
  location: string;
  projects: string[];
}

export const TICKETS: readonly Ticket[] = [
  {
    id: 'SR-4567',
    priority: 'Medium',
    owner: 'Support Team',
    status: 'Waiting for Customer',
    summary: 'VPN drops every hour'
  }
];

export const EMPLOYEES: readonly Employee[] = [
  {
    id: 'E1042',
    name: 'Dana Whitfield',
    department: 'Finance',
    manager: 'Robert Smith',
    location: 'London',
    projects: ['Q3 Budget Review', 'ERP Migration']
  }
];
