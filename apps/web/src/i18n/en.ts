// Every text of the client pages (the admin panel has its own, in English). gu.ts and hi.ts must have the
// same keys: a missing line fails the typecheck.

const s = (n: number) => (n === 1 ? '' : 's');

/** Errors the server may answer with on these pages, by code. In English its own message is shown. */
export type ErrorCode =
  | 'OFFLINE'
  | 'RATE_LIMITED'
  | 'BAD_CREDENTIALS'
  | 'NOT_SIGNED_IN'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'INVALID_STATE'
  | 'TRANSCRIPT_CHANGED'
  | 'TRANSCRIPT_LOCKED'
  | 'TRANSCRIPT_INVALID'
  | 'EMPTY_TRANSCRIPT'
  | 'DRAFT_NOT_SAVED'
  | 'NO_SPEECH'
  | 'NO_AUDIO'
  | 'AUDIO_UNREADABLE'
  | 'CHUNKS_MISSING'
  | 'RECORDING_CLOSED'
  | 'RECORDING_TOO_LARGE'
  | 'RECORDING_TOO_LONG'
  | 'TOO_LONG'
  | 'MEETING_BUSY'
  | 'ALREADY_ANSWERED'
  | 'ALREADY_GENERATING'
  | 'DETAILS_REQUIRED'
  | 'INVALID_PHONE'
  | 'BUSINESS_CHANGED'
  | 'NAME_REQUIRED'
  | 'TEXT_REQUIRED'
  | 'TEXT_DELETED'
  | 'NOT_ENOUGH_DATA'
  | 'WHATSAPP_INVALID_NUMBER'
  | 'WHATSAPP_TEMPLATE'
  | 'WHATSAPP_TOKEN'
  | 'WHATSAPP_RATE_LIMITED'
  | 'WHATSAPP_SENDER'
  | 'WHATSAPP_FAILED';

export const en = {
  /** Where another language has its own line for a server error; null: what the server says is shown */
  errors: null as Record<ErrorCode, string> | null,
  common: {
    failed: 'Something went wrong. Please try again.',
    notPossible: 'This is not possible right now. Nothing is lost.',
    loading: 'Loading…',
    tryAgain: 'Try again',
    cancel: 'Cancel',
    close: 'Close',
    discard: 'Discard',
    continue: 'Continue',
    tenDigits: 'A mobile number has 10 digits.',
    connectionLost: 'Connection lost. Trying again…',
    pageFailed: 'This page could not be shown. Saved work and a running recording are not affected.',
    skip: 'Skip to content',
  },
  header: {
    language: 'Language',
    newMeeting: 'New meeting',
    account: 'Account',
    adminPanel: 'Admin panel',
    signOut: 'Sign out',
    recording: 'Recording',
  },
  signIn: {
    title: 'Sign in',
    email: 'Email',
    password: 'Password',
    newOrganization: 'New organization',
    closed: "New organizations can't be created here. Ask your administrator to add you.",
  },
  home: {
    title: 'Let’s Grow Your Business, Hand in Hand.',
    tell: 'Share your business story with us. We’d love to hear it.',
    working: 'Hang tight — we’re shaping what you told us into a plan.',
    box: 'Tell us about your business',
    placeholder: 'What’s your business all about? Type or tap the mic.',
    create: 'Create website',
    notStarted: 'We could not start. Please try again.',
    stopped: 'The recording was stopped.',
    quickLead: 'Quick lead',
  },
  recorder: {
    label: 'Recording',
    start: 'Start Recording',
    stop: 'Stop Recording',
    more: 'Record more',
    waiting: 'Waiting for the microphone…',
    processing: 'Processing Audio…',
    recording: 'Recording…',
    consent: 'By starting, you confirm everyone here agrees to be recorded.',
    kept: (audio: number, text: number) =>
      `Audio is deleted after ${audio} day${s(audio)}, the transcript after ${text} day${s(text)}.`,
    other: 'Another meeting is still recording or uploading.',
    blocked:
      'The browser blocked the microphone. Click the icon beside the address bar, allow the microphone, then start again.',
    unavailable:
      'No usable microphone was found. Check that it is connected and no other app is using it, then start again.',
    disconnected: 'The microphone was disconnected. Everything up to that moment is kept.',
    waitingParts: (n: number) =>
      `Connection problem: ${n} audio part${n === 1 ? ' is' : 's are'} waiting and will be sent again. Keep this page open.`,
    missingParts: (n: number) =>
      `${n} audio part${s(n)} (about ${n * 5} seconds) exist${n === 1 ? 's' : ''} only in this browser tab.`,
    withoutMissing: 'Continue without the missing audio',
    startOver: 'Start over',
    noisy: 'Noisy here. Hold the phone closer.',
    cancel: 'Cancel recording',
    discardAsk: 'Discard this recording?',
    keep: 'Keep recording',
  },
  live: {
    off: 'The words are written down after you stop. The recording is being saved.',
    label: 'Live transcript, editable',
    placeholder: 'Start talking, the words appear here.',
    catchingUp: 'Live text is catching up. The recording continues.',
    notSaved: 'Your corrections are not saved yet. They are kept in this window.',
    missing: (n: number) =>
      `${n} short passage${n === 1 ? ' is' : 's are'} missing from the live text. The audio is recorded, and the final text covers ${n === 1 ? 'it' : 'them'}.`,
  },
  meeting: {
    label: 'Meeting',
    interrupted: 'This recording was interrupted',
    otherWindow: (minutes: string) =>
      `If another window is still recording this meeting, stop it there. Otherwise continue with what was saved until then, about ${minutes} minutes.`,
    useSaved: 'Use the saved audio',
    keepOpen: 'Keep this page open until the recording is saved.',
    editText: 'Edit the text',
    /** The server's note about this recording has no code: another language says only to look at it. null: the note */
    note: null as { failed: string; check: string } | null,
    /** Why the text was not sent on by itself, by code. null: what the server says */
    blocked: null as Record<
      | 'SUBMITTER_UNAVAILABLE'
      | 'EMPTY_TRANSCRIPT'
      | 'TEXT_NOT_CONVERTED'
      | 'AUTO_SUBMIT_FAILED'
      | 'otherwise',
      string
    > | null,
  },
  progress: {
    generating: 'Generating',
    label: 'Progress',
    steps: ['Listening', 'Analyzing', 'Building your website'] as [string, string, string],
    receiving: 'Receiving what you said',
    understanding: 'Understanding your business',
    lookingUp: 'Looking up your business online',
    designing: 'Designing your website',
    images: 'Creating images',
    writing: 'Writing your pages',
    checks: 'Final checks',
  },
  now: {
    ready: 'Ready to listen',
    discarded: 'This recording was discarded',
    listening: 'Listening',
    listeningMore: 'You can correct the text while people talk.',
    saving: 'Saving the recording',
    stopped: 'The recording stopped',
    stoppedMore: 'You can start again when you are ready.',
    notSaved: 'Part of the recording is not saved yet',
    writing: 'Writing down what was said',
    writingMore: 'Your recording is safe. You can check the text as soon as it is ready.',
    safe: 'Your recording is safe',
    textNotReady: 'The text is not ready yet',
    textNotReadyMore: 'The text is not ready yet.',
    audioGone: 'The recording is no longer available.',
    review: 'Review the transcript',
    reviewMore:
      'Correct names, numbers and words, and check where each owner begins. No website is made before you submit.',
    creating: 'Creating your websites',
    readyOf: (ready: number, all: number) => `${ready} of ${all} ready.`,
    comeBack: 'You can close the page and come back.',
    notReady: 'Your websites are not ready yet',
    savedMore: 'What was said is saved.',
    some: 'Some websites are ready',
    someMore: 'What was said is saved, and the others can be tried again.',
    nothing: 'We could not make a website from this recording.',
    nothingMore: 'We did not hear what the business does. Edit the text, or record more about the business.',
    nothingTyped: 'We could not make a website from this.',
    nothingTypedMore: 'We did not hear what the business does. Edit the text and tell us more about it.',
    making: 'Making your website',
    unclear: 'Some parts were not clear',
    unclearMore: 'Check them to make the website.',
    notMade: 'Your website is not made yet',
    notMadeMore: 'You can start it below.',
    details: 'A few details are missing',
    detailsMore: 'Add them to make the website.',
    none: 'No website could be made yet',
    done: 'Websites ready',
    doneMore: 'Open one to see it as its visitors will.',
  },
  results: {
    label: 'Owners and websites',
    waitingLabel: 'Websites waiting for details',
    yourBusiness: 'Your business',
    noName: 'Business name missing',
    owner: (n: number) => `Owner ${n}`,
    making: 'Making the website…',
    missing: 'A few details are missing. Add them to make the website.',
    add: 'Add details',
    unclear: 'Some parts were not clear. Check them to make the website.',
    checkNow: 'Check now',
    notMade: 'The website is not made yet.',
    make: 'Make the website',
    checkHeard: 'Check what we heard',
    open: 'Open website',
    demo: 'View demo software',
    makingDemo: 'Making the demo software…',
    makingBoth: 'Making the website and the demo software…',
    makeDemo: 'Make demo software',
    demoMissing: 'This business also asked for software. The demo is not made yet.',
    demoFailed: 'The demo software could not be made. The website is ready.',
    notNow: 'Not now',
    /** The questions of the server, by the detail they ask for */
    questions: { description: 'What does the business sell or make?' },
    software: 'What should we make for this business?',
    softwareLabel: 'What to make',
    websiteOnly: 'Website only',
    both: 'Website and demo software',
  },
  unclear: {
    title: 'Please check what we heard',
    oneRecording: 'One recording',
    /** After the name of the business. `listen`: the part can be played */
    intro: (parts: number, listen: boolean) =>
      `${parts === 1 ? 'one part was' : 'some parts were'} not clear. ${
        listen ? 'Listen, then correct the text.' : 'Correct the text if it is wrong.'
      }`,
    about: {
      owner_name: 'Owner’s name',
      business_name: 'Business name',
      contact_number: 'Mobile number',
      business: 'What the business does',
      passage: 'This part was not clear',
    },
    notHeard: 'Not heard',
    play: 'Play',
    stop: 'Stop',
    number: 'Enter all 10 digits, or choose “Leave as heard”.',
    playFailed: 'This part could not be played. Try again.',
    also: 'Also heard:',
    alsoFor: (about: string) => `Also heard: ${about}`,
    leave: 'Leave as heard',
    save: 'Save and continue',
  },
  website: {
    title: 'Website',
    preview: 'Website preview',
    demo: 'Demo software',
    demoOf: (name: string) => `${name}: demo software`,
    back: 'Back to the website',
  },
  share: {
    send: 'Send on WhatsApp',
    copy: 'Copy link',
    copied: 'Link copied',
    link: 'Link',
    openWhatsApp: 'Open WhatsApp',
    title: 'Send website on WhatsApp',
    titleDemo: 'Send website and demo software on WhatsApp',
    failed: 'Could not create the link. Please try again.',
    sendFailed: 'Could not send on WhatsApp. Please try again, or open WhatsApp instead.',
    invalid: 'Enter a valid mobile number, for example 98250 12345.',
    owner: 'Owner name',
    number: 'Mobile number',
    unsure: 'Number not confirmed',
    company: 'Company name',
    message: 'Message',
    /** `null`: the number has no name to show */
    from: (sender: string | null) =>
      `Sent from ${sender ?? 'your WhatsApp Business number'} with the approved message.`,
    instead: 'Open in WhatsApp instead',
    sending: 'Sending…',
    sent: 'Sent ✓',
    delivered: 'Delivered ✓✓',
    read: 'Read ✓✓',
  },
  /** The window with what was heard, before a website is made from it */
  checkText: {
    title: 'Check your text',
    text: 'Your text',
    saved: 'Saved',
    generate: 'Generate website',
    starting: 'Starting…',
    edit: 'Edit text',
    preview: 'Your text is ready',
    placeholder: 'Tell us about the business: name, owner, mobile number and what it does.',
    empty: 'We did not hear any words. Type your text here, or record again.',
    check: 'Some words may be missing or not clear. Please check names and numbers.',
    several: 'More than one business was recorded. Each one gets its own website.',
    notUsed: 'Not used for a website',
    notSaved: 'Your text could not be saved. It is still here. Please try again.',
    notStarted: 'We could not start the website. Your text is still here. Please try again.',
  },
  review: {
    label: 'Transcript',
    useFinal: 'Use the final text',
    liveEdited:
      'This is the live text with your corrections. The final text of the whole recording is at the bottom for comparison.',
    saveFirst: 'Save the transcript before recording more.',
    saveFailed: 'The draft could not be saved. Close this and save it first.',
    owners: (n: number) => `${n} owner${s(n)}`,
    checked: (n: number, all: number) => `${n} of ${all} checked`,
    submit: 'Submit & Generate Websites',
    submitting: 'Submitting…',
    original: 'Original text, unchanged',
    speakers: 'Speaker numbers are estimated from the sound and may be wrong.',
    speaker: (n: string) => `speaker ${n}`,
    nearby: 'Left out, because it seems to be from people nearby:',
    about: (owners: number) =>
      `A website is made for ${owners === 1 ? 'one owner' : `${owners} owners`}. The text is sent to an AI text service; image and search services may be used too. Nothing is published: you review each website first. The websites are written in English.`,
    unchecked: (n: number, all: number) =>
      `${n} of ${all} parts are not ticked as “Boundary checked”. They will be flagged for review.`,
    unassigned: (n: number) =>
      `${n} ${n === 1 ? 'passage belongs' : 'passages belong'} to no owner and will not be used.`,
    confirm: 'I have reviewed the whole transcript.',
    nothingSent: 'Nothing was submitted.',
    notNow: 'Websites cannot be made right now. Your text is saved.',
    back: 'Back to the transcript',
    recording: (n: number, length: string) => `Recording ${n}, ${length}`,
  },
  editor: {
    changed: 'This transcript was also changed in another window.',
    mine: 'Keep my text',
    theirs: 'Load the other text',
    saveAgain: 'Save again',
    stillHere: 'Your text is still here.',
    saved: 'Draft saved',
    saving: 'Saving…',
    save: 'Save draft',
    short: 'Very little text. Is this really an owner?',
    boundary:
      '“Next Business Owner” also appears inside a sentence here. Split the text if a new owner starts.',
    unassignedText: 'This text does not belong to any owner yet.',
    find: 'Find in transcript',
    next: (n: number) => `Next of ${n}`,
    suggest: 'Suggest owners again',
    split: (n: number) =>
      `The split into owners is a suggestion, based on the phrase “Next Business Owner” (heard: ${n}×). Correct it where needed.`,
    notAssigned: 'Not assigned',
    boundaryChecked: 'Boundary checked',
    text: (title: string) => `${title}: transcript text, editable`,
    newOwner: 'Start a new owner at the cursor',
    join: 'Join with the one above',
    notOwner: 'Not an owner',
    isOwner: 'This is an owner',
  },
  lead: {
    title: 'We’re Just a Call Away',
    intro: 'Just share your name and number, and we’ll call you back soon.',
    say: 'Tell us your name and number',
    stop: 'Stop',
    closeLabel: 'Close quick lead',
    tapSay: 'Tap the mic and tell us your name and number',
    tapNext: 'Who’s next? Tell us your name and number',
    example: '“Maru naam Ramesh Patel chhe, number 98765 43210”',
    languages: 'Gujarati, Hindi or English',
    typeInstead: 'Type instead',
    voiceInstead: 'Use voice instead',
    auto: 'Saved automatically after you speak',
    busyRecorder: 'The microphone is recording a meeting.',
    listening: 'Listening… tap to stop',
    starting: 'Starting the microphone…',
    sayBoth: 'Tell us your name and number, close to the phone',
    sayNumber: 'Now tell us your mobile number',
    sayName: 'Now tell us your name',
    sayRest: 'Now tell us the rest of your number',
    hearing: 'Hearing you…',
    recognising: 'Recognising',
    closer: 'Hold the phone closer and speak into it',
    dead: 'No sound from the microphone. Is it muted?',
    offline: 'No connection. What you say is kept and saved later.',
    failing: 'Voice is not answering right now. We are still listening and keep trying.',
    manyNotes: 'Many voice notes just now. One moment…',
    tapOn: 'Tap to continue',
    tapOnMore: 'Listening was interrupted. Nothing that was heard is lost.',
    cancelRec: 'Cancel recording',
    cancelHint: 'Stop listening: nothing is kept',
    heard: (text: string) => `Heard: “${text}”`,
    /** Read out once when a lead was heard */
    heardAloud: (name: string | null, phone: string, seconds: number) =>
      `Heard: ${name ?? 'no name'}, ${phone}. Saved by itself in ${seconds} seconds.`,
    saved: 'Saved successfully',
    savedMore: 'Name and number saved.',
    savedCheck: 'Our team will check the details.',
    again: 'Already saved',
    againMore: 'We already have this number.',
    voiceDown: 'Voice is not available right now, please type.',
    unsupported: 'This browser cannot use the microphone here.',
    notices: {
      unclear: 'We couldn’t make out the words.',
      'no-details': 'No name or number in that.',
      talk: 'No name or number in that.',
      again: 'Please tell us your name and mobile number again.',
      'no-sound': 'No sound came from the microphone. Check that it is not muted or used by another app.',
      nobody: 'We couldn’t hear anyone close to the phone. Tap again and speak near it.',
      lost: 'The microphone was taken by another app or a call.',
    },
    /** Why `n` leads heard are not saved yet */
    unsent: {
      offline: (n: number) => `No connection. ${kept(n)} when the connection is back.`,
      busy: (n: number) => `Many leads just now. ${kept(n)} in a moment.`,
      refused: (n: number) =>
        `This page may not save now. Sign in or open the link again. ${kept(n)} after that.`,
      server: (n: number) => `The server does not answer properly. ${kept(n)} as soon as it does.`,
    },
    discardAsk: 'Discard this lead?',
    discardMore: 'The name, number and recording will not be saved.',
    keepEditing: 'Keep editing',
    form: 'Type your name and number',
    name: 'Name',
    number: 'Mobile number',
    namePlaceholder: 'Your name',
    note: 'Note',
    notePlaceholder: 'Anything to remember? (optional)',
    numberHint: 'Spaces, +91 or 0 in front are fine.',
    numberBad: 'Not a 10-digit mobile number.',
    numberInvalid: 'Enter a 10-digit mobile number',
    taken: 'This number is already saved for another lead.',
    inWork: 'Our team is already working on this one.',
    save: 'Save',
    saveLead: 'Save lead',
    saving: 'Saving…',
    notSaved: 'Could not save. Please try again.',
    check: 'Check and save',
    heardTitle: 'Heard',
    noNameHeard: 'Name not heard',
    noNumberHeard: 'Number not heard',
    edit: 'Edit',
    editName: 'Edit name',
    editNumber: 'Edit mobile number',
    notMobile: (heard: string) =>
      `“${heard}” was heard, which is not a ten-digit mobile number. Please say the number again.`,
    doubts: {
      number: 'Two different numbers were heard. Our team will check which one is right.',
      name: 'More than one person was heard. Our team will check the name.',
      parts: 'The details were said separately. Our team will check them.',
    },
    savingIn: (seconds: number) => `Saving in ${seconds}…`,
    forCheck: 'Saved for our team to check.',
    nextCan: 'The next person can speak now.',
    nothingToPress: 'Nothing to press.',
    recordAgain: 'Record again',
    linkGone: 'This link is no longer active.',
    unreachable: 'The server cannot be reached right now. Please try again in a moment.',
    forget: 'Forget this device',
    forgetAsk: 'Forget this device?',
    forgetMore: 'Quick lead will need signing in on this device, or opening the Quick lead link again.',
    forgetDo: 'Forget device',
  },
  mic: {
    problems: {
      blocked: { title: 'The microphone is blocked', text: '' },
      dismissed: { title: 'The microphone is not allowed yet', text: 'Tap again and choose Allow.' },
      system: {
        title: 'The microphone is turned off for this browser',
        text: 'Allow it in the settings of this device, under Privacy, Microphone.',
      },
      missing: {
        title: 'No microphone was found',
        text: 'Connect one, or close the app or call that is using it.',
      },
    },
    /** How to allow it in each browser. The names of menus are those of the browser */
    steps: {
      desktop: ['Click the icon left of the address', 'Set Microphone to Allow'],
      android: ['Tap the icon left of the address', 'Tap Permissions', 'Set Microphone to Allow'],
      iphone: [
        'Tap aA or the page menu beside the address',
        'Tap Website Settings',
        'Set Microphone to Allow',
      ],
      firefox: ['Click the microphone icon left of the address', 'Remove “Blocked” next to Microphone'],
      safari: ['Open the Safari menu, then Settings for this website', 'Set Microphone to Allow'],
    },
    iphoneApp: (app: string) => [`Open Settings on this device and choose ${app}`, 'Turn on Microphone'],
  },
  list: {
    title: 'Saved leads',
    show: 'Show',
    hide: 'Hide',
    showLabel: 'Show saved leads',
    hideLabel: 'Hide saved leads',
    empty: 'No leads yet. Each one saved appears here.',
    failed: 'The list cannot be loaded right now.',
    all: 'All leads',
    updated: 'Lead updated.',
    deleted: 'Lead deleted.',
    noName: 'No name',
    check: 'Check',
    checkHint: 'Please check the name and number',
    edit: 'Edit',
    editWho: (who: string) => `Edit ${who}`,
    delete: 'Delete',
    deleteWho: (who: string) => `Delete ${who}`,
    deleteAskWho: (who: string) => `Delete ${who}?`,
    deleteAsk: 'Delete this lead?',
    keep: 'Keep',
    saveChanges: 'Save changes',
    saving: 'Saving',
    cancelChanges: 'Cancel changes',
    notUpdated: 'Could not update. Please try again.',
    notDeleted: 'Could not delete. Please try again.',
  },
  edit: {
    open: 'Edit',
    openWho: (name: string) => `Edit ${name}`,
    title: 'Correct the text',
    text: 'What we heard',
    deleted: 'The text of this meeting was deleted. You can still edit the details.',
    details: 'Details',
    name: 'Business name',
    owner: 'Owner’s name',
    number: 'Mobile number',
    numberWrong: (digits: number) =>
      digits === 10
        ? 'This is not a mobile number. It starts with 6, 7, 8 or 9.'
        : `A mobile number has 10 digits. This one has ${digits}.`,
    notSaved: 'This could not be updated. Please try again. What you typed is still here.',
    does: 'What the business does',
    products: 'Products or services, one on each line',
    note: 'A new version of the website will be made. It takes a few minutes.',
    save: 'Update and make the website again',
    leave: 'Close without saving your changes?',
    keep: 'Keep editing',
    discard: 'Discard changes',
    making: 'Making the new version. The website below stays until it is ready.',
    makingBoth: 'Making the new website and the demo software. The website below stays until they are ready.',
    softwareFromText: 'If the text asks for software, it is made as well.',
    failed: 'The new version could not be made. Your website is still here and your changes are saved.',
  },
};

function kept(n: number) {
  return `${n === 1 ? '1 lead is' : `${n} leads are`} kept here and saved by itself`;
}

export type Dictionary = typeof en;

/** Another language: every line, and its own lines for what the server says */
export type Translation = Omit<Dictionary, 'errors' | 'meeting'> & {
  errors: NonNullable<Dictionary['errors']>;
  meeting: { [K in keyof Dictionary['meeting']]: NonNullable<Dictionary['meeting'][K]> };
};
