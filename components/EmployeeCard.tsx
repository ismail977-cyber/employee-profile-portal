import Link from 'next/link';
import Avatar from './Avatar';
import { formatDate, type Employee } from '@/lib/types';

const designationBadge: Record<string, string> = {
  'Expert Advisor': 'bg-purple-100 text-purple-800',
  'Executive Advisor': 'bg-blue-100 text-blue-800',
  'Trainee Advisor': 'bg-amber-100 text-amber-800',
};

export default function EmployeeCard({ employee }: { employee: Employee }) {
  return (
    <Link
      href={`/employee/${employee.employeeId}`}
      className="block rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-brand-500 hover:shadow-md"
    >
      <div className="flex items-start gap-4">
        <Avatar
          key={employee.photoUrl || 'no-photo'}
          name={employee.employeeName}
          photoUrl={employee.photoUrl}
        />
        <div className="min-w-0">
          <h3 className="truncate font-semibold text-slate-900">{employee.employeeName}</h3>
          <p className="text-sm text-slate-500">{employee.employeeId}</p>
          <span
            className={`mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${
              designationBadge[employee.designation] || 'bg-slate-100 text-slate-700'
            }`}
          >
            {employee.designation}
          </span>
        </div>
      </div>
      <dl className="mt-4 space-y-1.5 text-sm text-slate-600">
        <div className="flex justify-between gap-2">
          <dt className="text-slate-400">Team</dt>
          <dd className="text-right font-medium text-slate-700">{employee.teamName || '—'}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-slate-400">Status</dt>
          <dd className="text-right font-medium text-slate-700">{employee.employmentStatus || '—'}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-slate-400">Joined</dt>
          <dd className="text-right font-medium text-slate-700">{formatDate(employee.joiningDate)}</dd>
        </div>
      </dl>
    </Link>
  );
}
