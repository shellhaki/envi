package com.envisecrets.vault.autofill

import android.app.assist.AssistStructure
import android.os.CancellationSignal
import android.service.autofill.AutofillService
import android.service.autofill.FillCallback
import android.service.autofill.FillRequest
import android.service.autofill.FillResponse
import android.service.autofill.SaveCallback
import android.service.autofill.SaveRequest

// The autofill brain of Envi Vault. Android asks this service to fill login
// forms in apps and browsers; Chrome and most apps route here when Envi is
// chosen as the default autofill provider in system settings.
//
// Implementation order (each step is shippable on its own):
//  1. Parse AssistStructure: find username/password/autofillable fields.
//  2. Match the app package / web domain against vault items (exact host first).
//  3. Present the dataset picker; on selection, fill via FillResponse
//     (respecting FLAG_AUTHENTICATE) with biometric gating before reveal.
//  4. onSaveRequest: offer to save new credentials the user just created.
class VaultAutofillService : AutofillService() {

    override fun onFillRequest(
        request: FillRequest,
        cancellationSignal: CancellationSignal,
        callback: FillCallback,
    ) {
        // TODO: structure parsing + item matching (see class notes).
        callback.onSuccess(null)
    }

    override fun onSaveRequest(request: SaveRequest, callback: SaveCallback) {
        // TODO: offer to save newly created credentials after unlock.
        callback.onSuccess()
    }
}
