package com.envisecrets.vault

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp

// Envi Vault (Android) — scaffold v0.1.
// Unlock flow (implemented next, in this order):
//  1. Vault password -> Argon2id -> KEK (interactive parameters, salt stored with the vault record).
//  2. KEK unwraps the vault key (AES-256-GCM wrapped blob in encrypted storage).
//  3. BiometricPrompt can re-unlock the same vault key via Android Keystore (API 26+),
//     so returning users unlock with fingerprint/face instead of typing.
//  4. Items are ciphertext synced from the Envi API and decrypted locally only.
// See ../README.md in this folder for the protocol notes shared with the web PWA.
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { VaultApp() }
    }
}

@Composable
private fun VaultApp() {
    var password by remember { mutableStateOf("") }
    MaterialTheme {
        Surface(modifier = Modifier.fillMaxSize()) {
            Column(modifier = Modifier.fillMaxSize().padding(24.dp)) {
                Text("Envi Vault", style = MaterialTheme.typography.headlineMedium)
                Spacer(Modifier.height(8.dp))
                Text("Unlock your vault. Your passwords never leave this device unencrypted.", style = MaterialTheme.typography.bodyMedium)
                Spacer(Modifier.height(24.dp))
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it },
                    label = { Text("Vault password") },
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(16.dp))
                Button(onClick = { /* TODO: derive key, unwrap vault key, load items */ }, modifier = Modifier.fillMaxWidth()) {
                    Text("Unlock")
                }
                Spacer(Modifier.height(12.dp))
                Text("Biometric unlock arrives with the keystore KEK in the next slice.", style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}
