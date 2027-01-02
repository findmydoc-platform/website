import blogBackground from '../assets/blog-background.webp'
import clinicConsultation from '../assets/clinic-consultation.webp'
import clinicConsultationRoom from '../assets/clinic-consultation-room.webp'
import clinicDentalSuite from '../assets/clinic-dental-suite.webp'
import clinicDiagnosticsRoom from '../assets/clinic-diagnostics-room.webp'
import clinicExteriorModern from '../assets/clinic-exterior-modern.webp'
import clinicEyeExamRoom from '../assets/clinic-eye-exam-room.webp'
import clinicHospitalExterior from '../assets/clinic-hospital-exterior.webp'
import clinicHospitalCorridor from '../assets/clinic-hospital-corridor.webp'
import clinicLaboratoryBench from '../assets/clinic-laboratory-bench.webp'
import clinicLobbyReception from '../assets/clinic-lobby-reception.webp'
import clinicLocationIzmir from '../assets/clinic-location-izmir.webp'
import clinicProfileGalleryReception from '../assets/clinic-profile-gallery-reception.webp'
import clinicRehabilitationGym from '../assets/clinic-rehabilitation-gym.webp'
import clinicSurgicalPrepRoom from '../assets/clinic-surgical-prep-room.webp'
import clinicTelemedicineWorkstation from '../assets/clinic-telemedicine-workstation.webp'
import clinicWaitingArea from '../assets/clinic-waiting-area.webp'
import clinicInterior from '../assets/content-clinic-interior.webp'
import doctorPortrait from '../assets/doctor-portrait.webp'
import featureBackground from '../assets/feature-background.webp'
import medicalHero from '../assets/medical-hero.webp'
import accountMenuAvatarGenerated from '../assets/account-menu-avatar-generated.webp'
import aboutHeroStartupTeam from '../assets/about-hero-startup-team.webp'
import postHeroExamRoom from '../assets/post-hero-exam-room.webp'
import teamPortraitAnilGoekduman from '../assets/team-portrait-anil-goekduman.webp'
import teamPortraitOezenGuenes from '../assets/team-portrait-oezen-guenes.webp'
import teamPortraitSebastianSchuetze from '../assets/team-portrait-sebastian-schuetze.webp'
import teamPortraitVolkanKablan from '../assets/team-portrait-volkan-kablan.webp'
import teamPortraitYoussefAdlah from '../assets/team-portrait-youssef-adlah.webp'
import testimonialPortraitAlexMorgan from '../assets/testimonial-portrait-alex-morgan.webp'
import testimonialPortraitNinaFeld from '../assets/testimonial-portrait-nina-feld.webp'
import testimonialPortraitRobertHayes from '../assets/testimonial-portrait-robert-hayes.webp'
import ankaraDentalRoom from '../assets/ankara-dental-room.webp'
import antalyaExamRoom from '../assets/antalya-exam-room.webp'
import bosphorusTreatmentRoom from '../assets/bosphorus-treatment-room.webp'
import bursaDentalRoom from '../assets/bursa-dental-room.webp'
import egeClinicCorridor from '../assets/ege-clinic-corridor.webp'
import bursaWaitingRoom from '../assets/bursa-waiting-room.webp'
import istanbulConsultationRoom from '../assets/istanbul-consultation-room.webp'
import rivieraTreatmentRoom from '../assets/riviera-treatment-room.webp'
import doctorPortraitOne from '../assets/doctor-portrait-one.webp'
import doctorPortraitTwo from '../assets/doctor-portrait-two.webp'
import doctorPortraitThree from '../assets/doctor-portrait-three.webp'

export { holdingHeroMedia as storyHoldingHeroMedia } from '@/features/temporaryLandingMode/heroMedia'

export const getStoryImageSrc = (image: string | { src: string }) => (typeof image === 'string' ? image : image.src)

export const storyClinicProfileDoctorPortraits = [doctorPortraitOne, doctorPortraitTwo, doctorPortraitThree].map(
  getStoryImageSrc,
)

export const storyClinicImages = {
  blog: {
    background: blogBackground,
    consultation: clinicConsultationRoom,
    diagnostics: clinicDiagnosticsRoom,
    postHeroExamRoom,
  },
  clinicDetail: {
    consultation: clinicConsultation,
    diagnostics: clinicDiagnosticsRoom,
    exterior: clinicExteriorModern,
    lab: clinicLaboratoryBench,
    rehabilitation: clinicRehabilitationGym,
    treatmentRoom: postHeroExamRoom,
  },
  landing: {
    aboutHero: aboutHeroStartupTeam,
    blogBackground,
    featureBackground,
    hero: medicalHero,
    processConsultation: clinicConsultationRoom,
    processProfile: clinicLobbyReception,
    processVerification: clinicDiagnosticsRoom,
    processConnection: clinicTelemedicineWorkstation,
  },
  listing: {
    consultation: clinicConsultation,
    dental: clinicDentalSuite,
    diagnostics: clinicDiagnosticsRoom,
    exterior: clinicHospitalExterior,
    eyeCare: clinicEyeExamRoom,
    hospitalCorridor: clinicHospitalCorridor,
    interior: clinicInterior,
    lobby: clinicLobbyReception,
    rehabilitation: clinicRehabilitationGym,
    surgicalPrep: clinicSurgicalPrepRoom,
    telemedicine: clinicTelemedicineWorkstation,
    waitingArea: clinicWaitingArea,
  },
  shared: {
    exterior: clinicHospitalExterior,
    hero: medicalHero,
    interior: clinicInterior,
  },
} as const

export const storyPortraits = {
  accountMenuAvatar: accountMenuAvatarGenerated,
  doctor: doctorPortrait,
  team: {
    anil: teamPortraitAnilGoekduman,
    oezen: teamPortraitOezenGuenes,
    sebastian: teamPortraitSebastianSchuetze,
    volkan: teamPortraitVolkanKablan,
    youssef: teamPortraitYoussefAdlah,
  },
  testimonials: {
    alexMorgan: testimonialPortraitAlexMorgan,
    ninaFeld: testimonialPortraitNinaFeld,
    robertHayes: testimonialPortraitRobertHayes,
  },
} as const

export const storyClinicMedia = {
  consultation: {
    src: getStoryImageSrc(storyClinicImages.listing.consultation),
    alt: 'Doctor consulting with a patient',
  },
  dental: { src: getStoryImageSrc(storyClinicImages.listing.dental), alt: 'Modern dental treatment room' },
  diagnostics: { src: getStoryImageSrc(storyClinicImages.listing.diagnostics), alt: 'Modern diagnostics room' },
  eyeCare: { src: getStoryImageSrc(storyClinicImages.listing.eyeCare), alt: 'Clinic eye examination room' },
  exterior: { src: getStoryImageSrc(storyClinicImages.listing.exterior), alt: 'Modern clinic exterior' },
  hero: { src: getStoryImageSrc(storyClinicImages.listing.lobby), alt: 'Modern clinic reception lobby' },
  profileGalleryHero: {
    src: getStoryImageSrc(clinicProfileGalleryReception),
    alt: 'Bright clinic reception and patient welcome area',
  },
  hospitalCorridor: {
    src: getStoryImageSrc(storyClinicImages.listing.hospitalCorridor),
    alt: 'Bright hospital corridor',
  },
  interior: { src: getStoryImageSrc(storyClinicImages.listing.interior), alt: 'Bright clinic interior' },
  lab: { src: getStoryImageSrc(storyClinicImages.clinicDetail.lab), alt: 'Clinic laboratory workspace' },
  lobby: { src: getStoryImageSrc(storyClinicImages.listing.lobby), alt: 'Modern clinic reception lobby' },
  rehabilitation: { src: getStoryImageSrc(storyClinicImages.listing.rehabilitation), alt: 'Clinic rehabilitation gym' },
  surgicalPrep: {
    src: getStoryImageSrc(storyClinicImages.listing.surgicalPrep),
    alt: 'Clinic surgical preparation room',
  },
  telemedicine: {
    src: getStoryImageSrc(storyClinicImages.listing.telemedicine),
    alt: 'Clinic telemedicine workstation',
  },
  treatmentRoom: { src: getStoryImageSrc(storyClinicImages.clinicDetail.treatmentRoom), alt: 'Modern exam room' },
  waitingArea: { src: getStoryImageSrc(storyClinicImages.listing.waitingArea), alt: 'Patient waiting area' },
} as const

export const storyClinicProfileGallery = [
  { id: 'reception', ...storyClinicMedia.profileGalleryHero },
  { id: 'waiting-room', src: getStoryImageSrc(bursaWaitingRoom), alt: 'Clinic waiting room beside the reception desk' },
  { id: 'consultation', ...storyClinicMedia.consultation },
  { id: 'examination', src: getStoryImageSrc(antalyaExamRoom), alt: 'Examination room with diagnostic equipment' },
  { id: 'treatment', ...storyClinicMedia.treatmentRoom },
  { id: 'exterior', ...storyClinicMedia.exterior },
  { id: 'corridor', src: getStoryImageSrc(egeClinicCorridor), alt: 'Clinic corridor with open examination rooms' },
  {
    id: 'dental',
    src: getStoryImageSrc(ankaraDentalRoom),
    alt: 'Dental treatment room with a cream examination chair',
  },
  {
    id: 'private-treatment',
    src: getStoryImageSrc(bosphorusTreatmentRoom),
    alt: 'Private treatment room with a reclining chair',
  },
  {
    id: 'dental-imaging',
    src: getStoryImageSrc(bursaDentalRoom),
    alt: 'Dental room with a blue chair and imaging equipment',
  },
  {
    id: 'consultation-suite',
    src: getStoryImageSrc(istanbulConsultationRoom),
    alt: 'Consultation suite viewed from its seating area',
  },
  {
    id: 'procedure-room',
    src: getStoryImageSrc(rivieraTreatmentRoom),
    alt: 'Clinic procedure room with two treatment chairs',
  },
]

export const storyAssetStoragePaths = {
  interior: 'src/stories/assets/content-clinic-interior.webp',
  postHeroExamRoom: 'src/stories/assets/post-hero-exam-room.webp',
} as const

export const storyClinicLocationMap = getStoryImageSrc(clinicLocationIzmir)
