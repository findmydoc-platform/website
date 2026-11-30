import germanMessages from '@findmydoc-platform/ui-copy/de.json'
import englishMessages from '@findmydoc-platform/ui-copy/en.json'
import { createTranslator } from 'next-intl'
import type { ReactNode } from 'react'
import type { ClinicLocationMapCopy } from '@/components/molecules/ClinicLocationMap'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { getSavedClinicsTranslator } from '@/features/favorites/copy'
import { getListingComparisonTranslator } from '@/features/listingComparison/copy'
import { getInquiryFormTranslator } from '@/features/inquiryRequest/copy'
import {
  inquiryPreferredContactWindowOptions,
  inquiryTreatmentTimelineOptions,
} from '@/features/inquiryRequest/options'
import { getClinicProfileTranslator } from './overviewCopy'
import { getClinicReviewsCopy } from './reviewsCopy'

function createClinicProfileCopy(locale: UiCopyLocale) {
  const t = getClinicProfileTranslator(locale)
  const favorite = getSavedClinicsTranslator(locale)
  const listing = getListingComparisonTranslator(locale)
  const inquiry = getInquiryFormTranslator(locale)
  const priceFormatOptions = { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 } as const
  const priceLocale = locale === 'de' ? 'de-DE' : 'en-US'
  const wholePrice = new Intl.NumberFormat(priceLocale, { ...priceFormatOptions, minimumFractionDigits: 0 })
  const fractionalPrice = new Intl.NumberFormat(priceLocale, { ...priceFormatOptions, minimumFractionDigits: 2 })

  return {
    locale,
    retry: createTranslator({
      locale,
      messages: { errors: (locale === 'de' ? germanMessages : englishMessages).website.errors },
      namespace: 'errors',
    })('retry'),
    weekdays: {
      monday: t('location.weekdayMonday'),
      tuesday: t('location.weekdayTuesday'),
      wednesday: t('location.weekdayWednesday'),
      thursday: t('location.weekdayThursday'),
      friday: t('location.weekdayFriday'),
      saturday: t('location.weekdaySaturday'),
      sunday: t('location.weekdaySunday'),
    },
    number: new Intl.NumberFormat(locale).format,
    treatmentsPrice: (value: number) =>
      t('treatments.priceEstimate', { amount: (Number.isInteger(value) ? wholePrice : fractionalPrice).format(value) }),
    review: getClinicReviewsCopy(locale),
    favoriteControls: {
      save: favorite('save'),
      saved: favorite('saved'),
      saving: favorite('saving'),
      removing: favorite('removing'),
    },
    listing: {
      allSpecialties: listing('allSpecialties'),
      filters: listing('filters'),
      searchTreatments: listing('searchTreatments'),
      highestRated: listing('sortHighestRated'),
      previousPage: listing('previousPage'),
      nextPage: listing('nextPage'),
    },
    form: {
      heading: (accent: (text: ReactNode) => ReactNode) => inquiry.rich('form.heading', { accent }),
      timelineOptions: inquiryTreatmentTimelineOptions.map(({ value }) => ({
        value,
        label: inquiry(`options.${value}`),
      })),
      contactWindowOptions: inquiryPreferredContactWindowOptions.map(({ value }) => ({
        value,
        label: inquiry(`options.${value}`),
      })),
      name: inquiry('form.name'),
      signInAgain: inquiry('form.signInAgain'),
      reauthenticationHint:
        locale === 'de'
          ? 'Melden Sie sich in einem neuen Tab mit demselben Patientenkonto an. Kehren Sie dann hierher zurück und senden Sie die Anfrage erneut.'
          : 'Sign in with the same patient account in a new tab. Then return to this form and send your inquiry again.',
      treatment: inquiry('form.treatment'),
      treatmentPlaceholder: inquiry('form.treatmentPlaceholder'),
      doctor: inquiry('form.doctor'),
      doctorPlaceholder: inquiry('form.doctorPlaceholder'),
      message: inquiry('form.message'),
      identityLocked: inquiry('form.identityLocked'),
      accountDetails: inquiry('form.accountDetails'),
      firstName: inquiry('form.firstName'),
      lastName: inquiry('form.lastName'),
      phoneNumber: inquiry('form.phoneNumber'),
      email: inquiry('form.email'),
      timeline: inquiry('form.timeline'),
      timelinePlaceholder: inquiry('form.timelinePlaceholder'),
      contactWindow: inquiry('form.contactWindow'),
      contactWindowPlaceholder: inquiry('form.contactWindowPlaceholder'),
      consent: inquiry('form.consent'),
      continueRegistration: inquiry('form.continueRegistration'),
      viewSubmitted: inquiry('form.viewSubmitted'),
      saved: inquiry('form.saved'),
      sent: inquiry('form.sent'),
      validation: {
        emailInvalid: inquiry('validation.emailInvalid'),
        email: inquiry('validation.email'),
        firstName: inquiry('validation.firstName'),
        lastName: inquiry('validation.lastName'),
        message: inquiry('validation.message'),
        phoneNumber: inquiry('validation.phoneNumber'),
      },
    },
    navigation: {
      breadcrumb: t('navigation.breadcrumb'),
    },
    gallery: {
      action: (count: number) => t('gallery.action', { count }),
      close: t('gallery.close'),
      next: t('gallery.next'),
      position: (current: number, count: number) => t('gallery.position', { current, count }),
      previous: t('gallery.previous'),
      unavailable: t('gallery.unavailable'),
      openImage: (photo: string) => t('gallery.openImage', { photo }),
      thumbnail: (position: number, photo: string) => t('gallery.thumbnail', { position, photo }),
      loadFailure: t('gallery.loadFailure'),
      tryAnother: t('gallery.tryAnother'),
      closeInstruction: t('gallery.closeInstruction'),
      open: t('gallery.open'),
      dialogTitle: t('gallery.dialogTitle'),
      region: t('gallery.region'),
      instructions: t('gallery.instructions'),
      viewAll: t('gallery.viewAll'),
    },
    location: {
      closeDialog: t('location.closeDialog'),
      consent: t('location.consent'),
      heading: t('location.heading'),
      interactive: (clinic: string) => t('location.interactive', { clinic }),
      addressNotProvided: t('location.addressNotProvided'),
      preview: (clinic: string) => t('location.preview', { clinic }),
      attribution: t('location.attribution'),
      titleFor: (clinic: string) => t('location.titleFor', { clinic }),
      inCity: (city: string) => t('location.inCity', { city }),
      openingHours: t('location.openingHours'),
      localTime: t('location.localTime'),
      hoursHint: t('location.hoursHint'),
      closed: t('location.closed'),
      loading: t('location.loading'),
      loadFailed: t('location.loadFailed'),
      zoom: t('location.zoom'),
      zoomIn: t('location.zoomIn'),
      zoomOut: t('location.zoomOut'),
      zoomStatus: (scope: string, zoom: number, maxZoom: number) => t('location.zoomStatus', { scope, zoom, maxZoom }),
      neighbourhood: t('location.neighbourhood'),
      cityAndSurroundings: t('location.cityAndSurroundings'),
      region: t('location.region'),
      countryAndSurroundings: t('location.countryAndSurroundings'),
      mapFor: (clinic: string) => t('location.mapFor', { clinic }),
      viewLocation: t('location.viewLocation'),
      hoursRange: (
        opens: string,
        closes: string,
        opening: (text: ReactNode) => ReactNode,
        closing: (text: ReactNode) => ReactNode,
      ) => t.rich('location.hoursRange', { opens, closes, opening, closing }),
      panelTitle: t('location.panelTitle'),
      consentPlaceholder: t('location.consentPlaceholder'),
      previewUnavailable: t('location.previewUnavailable'),
    },
    trust: {
      accreditations: t('trust.accreditations'),
      bronze: t('trust.bronze'),
      gold: t('trust.gold'),
      languages: t('trust.languages'),
      ratingValue: (rating: string) => t('trust.ratingValue', { rating }),
      reviewCount: (count: number) => t('trust.reviewCount', { count }),
      silver: t('trust.silver'),
      unverified: t('trust.unverified'),
      verification: t('trust.verification'),
      clinicLanguages: t('trust.clinicLanguages'),
      notVerified: t('trust.notVerified'),
      rating: t('trust.rating'),
    },
    doctors: {
      heading: t('doctors.heading'),
      experience: (years: number) => t('doctors.experience', { years }),
      find: t('doctors.find'),
      team: t('doctors.team'),
      teaser: t('doctors.teaser'),
      viewAll: t('doctors.viewAll'),
      openPortrait: (doctor: string) => t('doctors.openPortrait', { doctor }),
      viewProfile: t('doctors.viewProfile'),
      viewProfileFor: (doctor: string) => t('doctors.viewProfileFor', { doctor }),
      tab: t('doctors.tab'),
      profile: t('doctors.profile'),
      years: (years: number) => t('doctors.years', { years }),
    },
    overview: {
      specialistCount: (count: number) => t('overview.specialistCount', { count }),
      about: t('overview.about'),
      explore: t('overview.explore'),
      profileInformation: t('overview.profileInformation'),
      back: t('overview.back'),
      languagesHelp: t('overview.languagesHelp'),
      doctorLanguagesHelp: t('overview.doctorLanguagesHelp'),
      findDoctorByLanguage: t('overview.findDoctorByLanguage'),
      verificationHelp: t('overview.verificationHelp'),
      verificationSummary: t('overview.verificationSummary'),
      verificationAndAccreditations: t('overview.verificationAndAccreditations'),
      exploreAccreditations: t('overview.exploreAccreditations'),
      practicalDetails: t('overview.practicalDetails'),
      moreAbout: t('overview.moreAbout'),
      allInformation: t('overview.allInformation'),
      locationSummary: t('overview.locationSummary'),
      aboutFor: (clinic: string) => t('overview.aboutFor', { clinic }),
      findmydocVerification: t('overview.findmydocVerification'),
      listedSpecialists: t('overview.listedSpecialists'),
      supportedClinicLanguages: t('overview.supportedClinicLanguages'),
      shortLanguages: t('overview.shortLanguages'),
    },
    reviews: {
      experiences: t('reviews.experiences'),
      teaser: t('reviews.teaser'),
      read: t('reviews.read'),
      contextLabel: t('reviews.contextLabel'),
      availability: t('reviews.availability'),
      unavailable: t('reviews.unavailable'),
      loaded: (loaded: number, total: number) => t('reviews.loaded', { loaded, total }),
      search: t('reviews.search'),
      filterRating: t('reviews.filterRating'),
      allRatings: t('reviews.allRatings'),
      stars: (rating: number) => t('reviews.stars', { rating }),
      sortBy: t('reviews.sortBy'),
      sort: t('reviews.sort'),
      recent: t('reviews.recent'),
      lowestRated: t('reviews.lowestRated'),
      loadedRange: (start: number, end: number, total: number) => t('reviews.loadedRange', { start, end, total }),
      noMatching: t('reviews.noMatching'),
      clearFilters: t('reviews.clearFilters'),
      pages: t('reviews.pages'),
      patientCount: (count: number) => t('reviews.patientCount', { count }),
      tab: t('reviews.tab'),
      nonePublished: t('reviews.nonePublished'),
      readResponse: t('reviews.readResponse'),
    },
    tabs: {
      overview: t('tabs.overview'),
      information: t('tabs.information'),
      earlier: t('tabs.earlier'),
      later: t('tabs.later'),
    },
    share: {
      action: t('share.action'),
      title: t('share.title'),
      copy: t('share.copy'),
      copied: t('share.copied'),
      manual: t('share.manual'),
      success: t('share.success'),
      failure: t('share.failure'),
    },
    treatments: {
      heading: t('treatments.heading'),
      find: t('treatments.find'),
      offered: t('treatments.offered'),
      teaser: t('treatments.teaser'),
      viewAll: t('treatments.viewAll'),
      details: t('treatments.details'),
      detailsFor: (treatment: string) => t('treatments.detailsFor', { treatment }),
      estimatedPrice: t('treatments.estimatedPrice'),
      selectFor: (treatment: string) => t('treatments.selectFor', { treatment }),
      priceEstimateNote: t('treatments.priceEstimateNote'),
      comparisonAction: t('treatments.comparisonAction'),
      comparisonActionFor: (treatment: string) =>
        t('treatments.comparisonActionFor', { treatment, action: t('treatments.comparisonAction') }),
    },
    directory: {
      noDoctors: t('directory.noDoctors'),
      noTreatments: t('directory.noTreatments'),
      searchDoctors: t('directory.searchDoctors'),
      searchDoctorOptions: t('directory.searchDoctorOptions'),
      filterSpecialty: t('directory.filterSpecialty'),
      noMatchingDoctors: t('directory.noMatchingDoctors'),
      noMatchingTreatments: t('directory.noMatchingTreatments'),
      clearSearch: t('directory.clearSearch'),
      resetFilters: t('directory.resetFilters'),
      range: (start: number, end: number, total: number) => t('directory.range', { start, end, total }),
      doctorPages: t('directory.doctorPages'),
      treatmentPages: t('directory.treatmentPages'),
      page: (page: number) => t('directory.page', { page }),
      selected: t('directory.selected'),
      selectTreatment: t('directory.selectTreatment'),
      previousPage: t('directory.previousPage'),
      nextPage: t('directory.nextPage'),
    },
    inquiry: {
      plan: t('inquiry.plan'),
      summary: t('inquiry.summary'),
      heading: t('inquiry.heading'),
      nextStep: t('inquiry.nextStep'),
      cardTitle: t('inquiry.cardTitle'),
      cardDescription: t('inquiry.cardDescription'),
      selection: t('inquiry.selection'),
      noTreatment: t('inquiry.noTreatment'),
      action: t('inquiry.action'),
      commitment: t('inquiry.commitment'),
      online: t('inquiry.online'),
      unavailable: t('inquiry.unavailable'),
      questions: t('inquiry.questions'),
      removeTreatment: t('inquiry.removeTreatment'),
      removeDoctor: t('inquiry.removeDoctor'),
      changeTreatment: t('inquiry.changeTreatment'),
      changeDoctor: t('inquiry.changeDoctor'),
      chooseTreatment: t('inquiry.chooseTreatment'),
      chooseDoctor: t('inquiry.chooseDoctor'),
      clearTreatment: t('inquiry.clearTreatment'),
      clearDoctor: t('inquiry.clearDoctor'),
      noOptions: t('inquiry.noOptions'),
      conversation: t('inquiry.conversation'),
      intro: t('inquiry.intro'),
      required: t('inquiry.required'),
      optional: t('inquiry.optional'),
      characters: (count: number, max: number) => t('inquiry.characters', { count, max }),
      consentExplanation: (clinic: string) => t('inquiry.consentExplanation', { clinic }),
      saving: t('inquiry.saving'),
      sending: t('inquiry.sending'),
      continue: t('inquiry.continue'),
      send: t('inquiry.send'),
      afterConfirmation: t('inquiry.afterConfirmation'),
      bookingNotice: t('inquiry.bookingNotice'),
      selected: t('inquiry.selected'),
      selectedFor: (name: string) => t('inquiry.selectedFor', { name }),
      chooseFor: t('inquiry.chooseFor'),
      chooseForName: (name: string) => t('inquiry.chooseForName', { name }),
      chooseTreatmentAndInquire: t('inquiry.chooseTreatmentAndInquire'),
      searchDoctorOptions: t('inquiry.searchDoctorOptions'),
      searchTreatmentOptions: t('inquiry.searchTreatmentOptions'),
      messagePlaceholder: t('inquiry.messagePlaceholder'),
      selectionInstruction: t('inquiry.selectionInstruction'),
      addPhone: t('inquiry.addPhone'),
      firstNameSummary: t('inquiry.firstNameSummary'),
      lastNameSummary: t('inquiry.lastNameSummary'),
      phoneSummary: t('inquiry.phoneSummary'),
      timeline: t('inquiry.timeline'),
      contactWindow: t('inquiry.contactWindow'),
      confirmAgreement: t('inquiry.confirmAgreement'),
      accountAuthorization: t('inquiry.accountAuthorization'),
    },
    privacy: {
      title: t('privacy.title'),
      intro: t('privacy.intro'),
      inquiry: (clinic: string) => t('privacy.inquiry', { clinic }),
      messages: t('privacy.messages'),
      messagesDescription: t('privacy.messagesDescription'),
      choice: t('privacy.choice'),
      choiceDescription: t('privacy.choiceDescription'),
      policy: t('privacy.policy'),
      policyNewTab: t('privacy.policyNewTab'),
    },
    favorite: {
      saved: t('favorite.saved'),
      save: t('favorite.save'),
    },
  }
}

export type ClinicProfileCopy = ReturnType<typeof createClinicProfileCopy>

const clinicProfileCopy = {
  de: createClinicProfileCopy('de'),
  en: createClinicProfileCopy('en'),
}

export function getClinicProfileCopy(locale: UiCopyLocale): ClinicProfileCopy {
  return clinicProfileCopy[locale]
}

export function getClinicLocationMapCopy(
  locale: UiCopyLocale,
  clinic: string,
  isPreview: boolean,
  zoom: number,
  maxZoom: number,
): ClinicLocationMapCopy {
  const { location, retry } = getClinicProfileCopy(locale)
  const scope =
    zoom >= 14
      ? location.neighbourhood
      : zoom >= 11
        ? location.cityAndSurroundings
        : zoom >= 8
          ? location.region
          : location.countryAndSurroundings
  return {
    region: isPreview ? location.mapFor(clinic) : location.interactive(clinic),
    scope,
    viewLocation: location.viewLocation,
    loading: location.loading,
    loadFailed: location.loadFailed,
    retry,
    zoom: location.zoom,
    zoomIn: location.zoomIn,
    zoomOut: location.zoomOut,
    zoomStatus: location.zoomStatus(scope, zoom, maxZoom),
  }
}
