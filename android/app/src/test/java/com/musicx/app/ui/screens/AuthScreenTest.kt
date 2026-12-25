package com.musicx.app.ui.screens

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import com.musicx.app.core.SessionState
import com.musicx.app.core.model.AuthStatus
import com.musicx.app.ui.theme.MusicXTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class AuthScreenTest {
    @get:Rule
    val compose = createComposeRule()

    private val server = "http://192.168.1.12:8008"

    @Test
    fun singlePageLoginFillsFieldsAndSubmits() {
        var login: Triple<String, String, String>? = null
        compose.setContent {
            MusicXTheme(themeMode = "light") {
                AuthScreen(
                    state = SessionState(loading = false, serverUrl = server),
                    onLogin = { s, u, p -> login = Triple(s, u, p) },
                    onRegister = { _, _, _, _ -> },
                )
            }
        }

        compose.onNodeWithText("MusicX").assertIsDisplayed()
        compose.onNodeWithText("登录").assertIsNotEnabled()
        compose.onAllNodes(hasSetTextAction()).assertCountEquals(3)

        compose.onAllNodes(hasSetTextAction())[1].performTextInput("alice")
        compose.onAllNodes(hasSetTextAction())[2].performTextInput("secret")
        compose.onNodeWithText("登录").assertIsEnabled().performClick()

        compose.runOnIdle {
            assertEquals(Triple(server, "alice", "secret"), login)
        }
    }

    @Test
    fun registerModeCollectsDisplayNameAndSubmits() {
        var login: Triple<String, String, String>? = null
        var register: List<String>? = null
        compose.setContent {
            MusicXTheme(themeMode = "light") {
                AuthScreen(
                    state = SessionState(loading = false, serverUrl = server),
                    onLogin = { s, u, p -> login = Triple(s, u, p) },
                    onRegister = { s, u, d, p -> register = listOf(s, u, d, p) },
                )
            }
        }

        compose.onNodeWithText("没有账号？注册").performClick()
        compose.onAllNodes(hasSetTextAction()).assertCountEquals(4)
        compose.onAllNodes(hasSetTextAction())[1].performTextInput("bob")
        compose.onAllNodes(hasSetTextAction())[2].performTextInput("Bob")
        compose.onAllNodes(hasSetTextAction())[3].performTextInput("secret")
        compose.onNodeWithText("注册并登录").performScrollTo().assertIsEnabled().performClick()

        compose.runOnIdle {
            assertNull(login)
            assertEquals(listOf(server, "bob", "Bob", "secret"), register)
        }
    }

    @Test
    fun showsServerErrorAndSetupHint() {
        compose.setContent {
            MusicXTheme(themeMode = "dark") {
                AuthScreen(
                    state = SessionState(
                        loading = false,
                        serverUrl = server,
                        authStatus = AuthStatus(setupRequired = true),
                        error = "无法连接服务器",
                    ),
                    onLogin = { _, _, _ -> },
                    onRegister = { _, _, _, _ -> },
                )
            }
        }

        compose.onNodeWithText("系统尚未初始化").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("无法连接服务器").performScrollTo().assertIsDisplayed()
    }
}
