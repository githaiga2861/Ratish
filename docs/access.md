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
| Family Member | None | Only what is shared with them | Own entry | No | No | Optional |

- Anyone who turns an authenticator on must use it, whatever their role.
- Nobody can change their own access, and an organization always keeps one administrator.
- Super Admins see organization names, plans and counts. No tenant policy mentions them.
- Custom roles are not built.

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

## Care, medications and operations

| Role | Care plans | Enter orders | Verify orders | Give medication | Delegate | Schedule and hours | Invoices and funds | Compliance |
|---|---|---|---|---|---|---|---|---|
| Organization Administrator | Yes | Yes | Yes | Yes | See | Manage | Yes | Manage |
| Facility Manager | Yes | Yes | No | Yes | See | Manage | No | Manage |
| Registered Nurse | Yes | Yes | Yes | Yes | Yes | See | No | See |
| LPN / Med Tech | Read | No | No | Yes | No | See | No | No |
| Caregiver | Read, assigned | No | No | Assigned residents | No | See | No | No |
| Billing Administrator | No | No | No | No | No | No | Yes | No |
| Licensor | Read | No | No | No | See | No | No | See |

- **Nobody verifies an order they entered,** or confirms a controlled drug count they made.
- **"Staff give it" orders** can be charted only by a registered nurse or a caregiver with a current delegation for that resident and task. The LPN / Med Tech role is treated as needing delegation, because the role mixes licensed and unlicensed people.
- **Family members** see one resident and only the categories agreed for them. They never see notes, vitals, medications or care plans.
- **Doses, notes, handovers, signatures, drills, completed forms and resident funds** are permanent. Mistakes are marked with a reason and stay visible.
- **Clocking in and out** still works when the plan has lapsed, because people must be paid.

The exact permissions are at the top of each migration, and `tests/db` proves them.
