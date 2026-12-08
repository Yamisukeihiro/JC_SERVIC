import {canAccessDashboard,type StaffRole,type DashboardMetrics} from './dashboard.ts';
export type ManagerAggregate=Omit<DashboardMetrics,'upcoming'>&{role:StaffRole;today:string};
const keys=['receivedThisMonth','receivedAllTime','pendingCount','outstandingConfirmed','customerCount','activeSubscriptions','dueWithin7Days','expiredCount'] as const;
export function parseAggregate(value:unknown):ManagerAggregate{
 if(!value||typeof value!=='object')throw Error('Invalid dashboard');
 const data=value as Record<string,unknown>;
 if(!canAccessDashboard(data.role)||typeof data.today!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(data.today)||!Number.isFinite(Date.parse(data.today))||new Date(data.today).toISOString().slice(0,10)!==data.today)throw Error('Invalid dashboard role/date');
 for(const k of keys)if(typeof data[k]!=='number'||!Number.isSafeInteger(data[k])||(data[k] as number)<0)throw Error('Invalid dashboard metric');
 if((data.receivedThisMonth as number)>(data.receivedAllTime as number)||(data.dueWithin7Days as number)>(data.activeSubscriptions as number))throw Error('Inconsistent dashboard');
 return Object.fromEntries(['role','today',...keys].map(k=>[k,data[k]])) as ManagerAggregate;
}
