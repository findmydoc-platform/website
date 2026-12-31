# Supabase Authentication Flows by Application Surface

## Clinic Onboarding and Access Activation

```mermaid
sequenceDiagram
    actor Platform as Platform Staff
    participant Application as Clinic Application
    participant Payload as Payload Onboarding Service
    participant Collections as Payload Collections
    participant Supabase as Supabase Auth
    participant Mail as Lettermint
    actor Staff as Clinic Staff
    participant Dashboard as Clinic Dashboard

    Platform->>Application: Approve registration request
    Application->>Payload: Provision with stable onboarding key
    Payload->>Collections: Create private clinic and approved initial clinicStaff through Local API
    Payload->>Collections: Resolve key before creation and enforce unique provisioning IDs
    Payload->>Supabase: Prepare or reconcile identity without native email
    Payload->>Collections: Bind the subject and mark identity synchronized
    Payload->>Application: Record linked participants or retryable failure
    Payload->>Collections: Reserve eligible invitation and enqueue delivery
    Payload->>Supabase: Generate link for the bound identity
    Payload->>Mail: Send prepared Website invitation
    Mail-->>Staff: Deliver link
    Staff->>Dashboard: Open callback and confirm
    Dashboard->>Payload: Confirm and complete through signed requests
    Note over Dashboard,Collections: Personal readiness and clinic assignment are evaluated separately
    Platform->>Collections: Public publication remains a separate quality decision
    Collections-->>Dashboard: Access becomes eligible on the next fresh Payload check
```

`clinicApplications` is the current trigger and audit record, not a permanent relationship on the clinic. A future CRM
can replace the trigger by sending the same stable onboarding command. Partial records retain that key. Retries reuse the same participants and refuse ambiguous historical records.
Private password evidence is governed by the [clinic participation contract](clinic-participation.md).

## Clinic Dashboard

```mermaid
sequenceDiagram
    actor User
    participant Browser as Dashboard Browser
    participant BFF as Dashboard BFF
    participant Supabase as Supabase Auth
    participant Payload as Payload API and Auth Strategy
    participant DB as Payload Database

    User->>Browser: Submit email and password
    Browser->>BFF: Same-origin login with CSRF proof
    BFF->>Supabase: Authenticate clinic account
    alt Supabase authenticates the account
        Supabase-->>BFF: Session
        BFF->>Payload: Check current staff access with clinic-scope-v1
        Payload->>DB: Resolve staff eligibility and current clinic set
        DB-->>Payload: Current staff and clinic state
        alt Eligible staff
            Payload-->>BFF: 200 with eligible clinics, possibly empty
            BFF-->>Browser: Complete sign-in with host-bound HttpOnly cookies
            Note over Browser,BFF: An empty clinic set opens a restricted workspace
        else Access denied or source temporarily unavailable
            Payload-->>BFF: 403 or 503
            BFF-->>Browser: Preserve session and direct to access or retry state
        else Invalid or unmatched identity
            Payload-->>BFF: 401
            BFF->>Supabase: Attempt one server-side session refresh
            alt Session refresh and verification succeed
                BFF->>Payload: Retry bootstrap once with renewed token
                Payload-->>BFF: Current access result
                BFF-->>Browser: Apply result and clear invalid session on second 401
            else Temporary or uncertain failure
                BFF-->>Browser: Preserve session and offer retry without clinic data
            else Confirmed invalid session
                BFF-->>Browser: Clear invalid cookies and return to login
            end
        end
    else Invalid credentials or Auth unavailable
        Supabase-->>BFF: Authentication failed or unavailable
        BFF-->>Browser: Controlled sign-in error
    end
```

The [Website bootstrap contract](../integrations/clinic-dashboard-api.md#payload-bootstrap-contract) defines the upstream outcomes. The [Dashboard BFF guide](https://github.com/findmydoc-platform/clinic-dashboard/blob/main/docs/authentication-and-bff.md#error-and-ui-state-mapping) explains how the Dashboard maps them to user states.

The [signed protocol](../integrations/auth-action-protocol.md) validates the action reference and destination on
callback `GET`. Only the same-origin confirmation `POST` consumes the token with `verifyOtp`. If Website confirmation
needs a retry, the Dashboard can resume with signed state for the same flow and verified subject without replaying
the token. Website rechecks eligibility before password completion.

The Dashboard browser calls only the Dashboard origin for application data. Tokens remain in host-bound `HttpOnly`
cookies and server code. Payload receives server-to-server requests from the BFF, so Dashboard origins are not Payload
CORS origins.

## Payload Admin

In Development and protected Preview, the [Workspace sign-in handler](supabase-provisioning.md#first-workspace-sign-in)
can create the platform staff record before it releases the Google session. Password sign-in requires an existing
record. Payload checks subsequent Admin requests for both sign-in methods.

```mermaid
sequenceDiagram
    actor Staff as Platform Staff
    participant Admin as Payload Admin Surface
    participant Payload as Payload Auth Strategy
    participant Supabase as Supabase Auth
    participant DB as Payload Database

    Staff->>Admin: Request Admin access
    Admin->>Payload: Present the session
    Payload->>Supabase: Verify the user and session
    Supabase-->>Payload: Return identity and sign-in method
    opt Google session
        Payload->>DB: Check approval for this session and origin
    end
    alt Valid session with any required approval
        Payload->>DB: Resolve platformStaff and current role
        alt Matching staff record and role
            Payload-->>Admin: Allow permitted operations
        else Missing or conflicting principal
            Payload-->>Admin: Deny Admin access
        end
    else Invalid session or missing approval
        Payload-->>Admin: Deny Admin access
    end
```

Only `platformStaff` can enter Payload Admin. Clinic staff and patients are explicitly denied.

## Patient Portal

```mermaid
sequenceDiagram
    actor Patient
    participant Portal as Website Portal
    participant Supabase as Supabase Auth
    participant Payload as Website Payload Boundary
    participant DB as Payload Database

    Patient->>Portal: Start patient authentication
    Portal->>Supabase: Authenticate or complete callback
    Portal->>Payload: Make an authenticated website request
    Payload->>DB: Ensure or resolve patients principal
    DB-->>Payload: Current patient principal
    Payload-->>Portal: Patient-scoped result
```

## Shared Authorization Facts

The Supabase claim chooses a principal collection only. Payload reads the current platform role, staff lifecycle and
auth synchronization state, clinic relation, and clinic approval/deletion state from the resolved principal for every
request. The shared strategy can create a patient record during authentication. It never creates staff.
Missing, duplicate, conflicting or unsynchronized principals fail closed.
