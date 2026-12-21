'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


// "Edit Profile" button + form for the employee profile page.
// Rendered only for the Team Leader (the page checks the role
// server-side; the API re-checks on save). After a successful save the
// server page is refreshed so the profile shows the new values.
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import EmployeeForm from '@/components/EmployeeForm';
import type { Employee } from '@/lib/types';

export default function EditEmployeeButton({
  employee,
  teams,
}: {
  employee: Employee;
  teams: string[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [savedNote, setSavedNote] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState('');

  return (
    <>
      <div className="flex items-center gap-3">
        {savedNote && <span className="text-sm font-medium text-emerald-700">{savedNote}</span>}
        <UiSdkButton variant="unstyled" size="unstyled"
          onClick={() => {
            setSavedNote('');
            setOpen(true);
          }}
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          Edit Profile
        </UiSdkButton>
        {!confirmRemove ? (
          <UiSdkButton variant="unstyled" size="unstyled"
            onClick={() => setConfirmRemove(true)}
            className="rounded-lg bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-100"
          >
            Remove Profile
          </UiSdkButton>
        ) : (
          <>
            <span className="text-sm font-medium text-red-700">
              Remove {employee.employeeName} permanently?
            </span>
            <UiSdkButton variant="unstyled" size="unstyled"
              disabled={removing}
              onClick={async () => {
                setRemoving(true);
                setRemoveError('');
                try {
                  const res = await fetch(`/api/employees/${employee.employeeId}`, { method: 'DELETE' });
                  const json = await res.json().catch(() => ({}));
                  if (!res.ok || !json.ok) throw new Error(json.error || 'Could not remove profile.');
                  router.push('/');
                  router.refresh();
                } catch (e) {
                  setRemoveError(e instanceof Error ? e.message : 'Could not remove profile.');
                  setRemoving(false);
                }
              }}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {removing ? 'Removing…' : 'Yes, Remove'}
            </UiSdkButton>
            <UiSdkButton variant="unstyled" size="unstyled"
              disabled={removing}
              onClick={() => setConfirmRemove(false)}
              className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
            >
              Cancel
            </UiSdkButton>
          </>
        )}
        {removeError && <span className="text-sm font-medium text-red-700">{removeError}</span>}
      </div>
      {open && (
        <EmployeeForm
          employee={employee}
          teams={teams}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            setSavedNote('Profile saved.');
            router.refresh();
          }}
        />
      )}
    </>
  );
}
