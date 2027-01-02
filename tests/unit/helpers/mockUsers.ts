export const mockUsers = {
  platform: (id = 1) => ({
    id,
    collection: 'platformStaff',
    role: 'admin',
  }),

  clinic: (id = 2, clinicId = 1) => ({
    id,
    collection: 'clinicStaff',
    clinic: clinicId,
    status: 'approved',
    authSync: { status: 'synced' },
    supabaseUserId: `subject-${id}`,
    assignmentScope: 'local',
    activationReadiness: {
      version: 'identity-v1',
      principalId: String(id),
      subject: `subject-${id}`,
      establishedAt: '2026-10-17T10:00:00.000Z',
    },
    accountCompletion: {
      source: 'initial-password',
      subject: `subject-${id}`,
      clinicId: String(clinicId),
      evidenceAt: '2026-10-03T07:00:00.000Z',
      observedAt: '2026-10-03T07:00:00.000Z',
    },
  }),

  patient: (id: string | number = 3) => ({
    id,
    collection: 'patients',
  }),

  anonymous: () => null,
}
