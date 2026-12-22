# Who can do what

| Role | Facilities | Residents | Staff access | Audit log | Billing | Authenticator |
|---|---|---|---|---|---|---|
| Organization Administrator | All, add and edit | All, add and edit | View and manage | View | View | Required |
| Facility Manager | Assigned, edit | Assigned facilities, add and edit | View, same facilities | No | No | Required |
| Registered Nurse | Assigned | Assigned facilities, edit | Own entry | No | No | Required |
| LPN / Med Tech | Assigned | Assigned facilities, view | Own entry | No | No | Optional |
| Caregiver | Assigned | Assigned residents, view | Own entry | No | No | Optional |
| Billing Administrator | All | Name, status and dates only | Own entry | No | View | Required |
| Licensor | Assigned | Assigned facilities, view | Own entry | No | No | Optional, end date required |
| Family Member | None | None until the Family Portal | Own entry | No | No | Optional |

- Anyone who turns an authenticator on must use it, whatever their role.
- Nobody can change their own access, and an organization always keeps one administrator.
- Super Admins see organization names, plans and counts. No tenant policy mentions them.
- The interface doesn't yet cover everything the database allows. Resident editing arrives in Phase 3, and custom roles later.

## Clinical records

| Role | Write notes, record vitals | Review alerts, set limits | Incidents |
|---|---|---|---|
| Organization Administrator | All residents | Yes | See, report, investigate and close all |
| Facility Manager, Registered Nurse | Their facilities | Their facilities | The same, in their facilities |
| LPN / Med Tech | Their facilities | No | Report, and see their own reports |
| Caregiver | Assigned residents | No | Report, and see their own reports |
| Licensor | Read only | No | See, in their facilities |
| Billing Administrator, Family Member | No access | No | No |

- Notes and incident reports are signed when saved. Nobody can change them, including administrators. Corrections are amendments.
- Mistaken vitals are struck out with a reason and stay visible.
- Discharge closes a record. Notes and vitals can be finished for 3 more days.
