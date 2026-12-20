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
