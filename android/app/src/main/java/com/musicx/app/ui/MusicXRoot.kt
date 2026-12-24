package com.musicx.app.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.LibraryMusic
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.core.content.ContextCompat
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.musicx.app.core.AppContainer
import com.musicx.app.core.SessionState
import com.musicx.app.ui.components.LocalAppContainer
import com.musicx.app.ui.components.MiniPlayer
import com.musicx.app.ui.screens.AuthScreen
import com.musicx.app.ui.screens.AlbumDetailScreen
import com.musicx.app.ui.screens.ArtistDetailScreen
import com.musicx.app.ui.screens.FavoritesScreen
import com.musicx.app.ui.screens.HistoryScreen
import com.musicx.app.ui.screens.HomeScreen
import com.musicx.app.ui.screens.LibraryScreen
import com.musicx.app.ui.screens.MineScreen
import com.musicx.app.ui.screens.NowPlayingScreen
import com.musicx.app.ui.screens.PlaylistDetailScreen
import com.musicx.app.ui.screens.PlaylistsScreen
import com.musicx.app.ui.screens.RankingsScreen
import com.musicx.app.ui.screens.SearchScreen
import com.musicx.app.ui.screens.SettingsScreen
import com.musicx.app.ui.theme.MusicXTheme
import androidx.compose.runtime.CompositionLocalProvider

object Routes {
    const val HOME = "home"
    const val LIBRARY = "library"
    const val SEARCH = "search"
    const val MINE = "mine"
    const val NOW_PLAYING = "now_playing"
    const val ALBUM = "album/{id}"
    const val ARTIST = "artist/{id}"
    const val PLAYLIST = "playlist/{id}"
    const val PLAYLISTS = "playlists"
    const val FAVORITES = "favorites"
    const val HISTORY = "history"
    const val RANKINGS = "rankings"
    const val SETTINGS = "settings"

    fun album(id: String) = "album/$id"
    fun artist(id: String) = "artist/$id"
    fun playlist(id: String) = "playlist/$id"
}

@Composable
fun MusicXRoot(container: AppContainer) {
    val session by container.session.state.collectAsState()
    val themeMode by container.prefs.themeFlow.collectAsState()

    MusicXTheme(themeMode = themeMode) {
        CompositionLocalProvider(LocalAppContainer provides container) {
            Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                when {
                    session.loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                    session.user != null -> MainScaffold(session)
                    else -> AuthScreen(
                        state = session,
                        onLogin = { server, u, p -> container.session.loginWithServer(server, u, p) },
                        onRegister = { server, u, d, p -> container.session.registerWithServer(server, u, d, p) },
                    )
                }
            }
        }
    }
}

@Composable
private fun MainScaffold(session: SessionState) {
    val container = LocalAppContainer.current
    val navController = rememberNavController()
    val backStack by navController.currentBackStackEntryAsState()
    val route = backStack?.destination?.route ?: Routes.HOME
    val playback by container.playback.state.collectAsState()
    val user = session.user ?: return
    val context = LocalContext.current

    LaunchedEffect(user.id, session.serverUrl) {
        container.playback.attach(session.serverUrl, user.id)
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
        LaunchedEffect(Unit) {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                runCatching { launcher.launch(Manifest.permission.POST_NOTIFICATIONS) }
            }
        }
    }

    val tabs = listOf(
        Triple(Routes.HOME, "首页", Icons.Default.Home),
        Triple(Routes.LIBRARY, "资料库", Icons.Default.LibraryMusic),
        Triple(Routes.SEARCH, "搜索", Icons.Default.Search),
        Triple(Routes.MINE, "我的", Icons.Default.Person),
    )
    val topRoutes = tabs.map { it.first }.toSet()
    var nowPlayingOpen by rememberSaveable { mutableStateOf(false) }
    val openNowPlaying: () -> Unit = { nowPlayingOpen = true }
    val closeNowPlaying: () -> Unit = { nowPlayingOpen = false }

    BackHandler(enabled = nowPlayingOpen) { closeNowPlaying() }

    Box(Modifier.fillMaxSize()) {
        Scaffold(
            bottomBar = {
                Column {
                    if (playback.current != null) {
                        MiniPlayer(onOpenNowPlaying = openNowPlaying)
                    }
                    if (route in topRoutes) {
                        NavigationBar {
                            tabs.forEach { (tabRoute, label, icon: ImageVector) ->
                                NavigationBarItem(
                                    selected = route == tabRoute,
                                    onClick = {
                                        navController.navigate(tabRoute) {
                                            popUpTo(navController.graph.findStartDestination().id) { saveState = true }
                                            launchSingleTop = true
                                            restoreState = true
                                        }
                                    },
                                    icon = { Icon(icon, contentDescription = label) },
                                    label = { Text(label) },
                                )
                            }
                        }
                    }
                }
            },
        ) { innerPadding ->
            val back: () -> Unit = { if (!navController.popBackStack()) Unit }
            NavHost(
                navController = navController,
                startDestination = Routes.HOME,
                modifier = Modifier.padding(innerPadding),
            ) {
            composable(Routes.HOME) {
                HomeScreen(
                    displayName = user.displayName.ifBlank { user.username },
                    onOpenAlbum = { navController.navigate(Routes.album(it)) },
                    onOpenArtist = { navController.navigate(Routes.artist(it)) },
                    onOpenPlaylist = { navController.navigate(Routes.playlist(it)) },
                    onOpenNowPlaying = openNowPlaying,
                )
            }
            composable(Routes.LIBRARY) {
                LibraryScreen(
                    onOpenAlbum = { navController.navigate(Routes.album(it)) },
                    onOpenArtist = { navController.navigate(Routes.artist(it)) },
                    onOpenNowPlaying = openNowPlaying,
                )
            }
            composable(Routes.SEARCH) {
                SearchScreen(
                    onOpenAlbum = { navController.navigate(Routes.album(it)) },
                    onOpenArtist = { navController.navigate(Routes.artist(it)) },
                    onOpenNowPlaying = openNowPlaying,
                )
            }
            composable(Routes.MINE) {
                MineScreen(
                    user = user,
                    libraryCount = session.libraries.size,
                    onOpenFavorites = { navController.navigate(Routes.FAVORITES) },
                    onOpenHistory = { navController.navigate(Routes.HISTORY) },
                    onOpenRankings = { navController.navigate(Routes.RANKINGS) },
                    onOpenPlaylists = { navController.navigate(Routes.PLAYLISTS) },
                    onOpenSettings = { navController.navigate(Routes.SETTINGS) },
                    onLogout = { container.session.logout() },
                )
            }
            composable(Routes.ALBUM, arguments = listOf(navArgument("id") { type = NavType.StringType })) { entry ->
                val id = entry.arguments?.getString("id").orEmpty()
                AlbumDetailScreen(albumId = id, onBack = back, onOpenNowPlaying = openNowPlaying)
            }
            composable(Routes.ARTIST, arguments = listOf(navArgument("id") { type = NavType.StringType })) { entry ->
                val id = entry.arguments?.getString("id").orEmpty()
                ArtistDetailScreen(
                    artistId = id,
                    onBack = back,
                    onOpenAlbum = { navController.navigate(Routes.album(it)) },
                    onOpenNowPlaying = openNowPlaying,
                )
            }
            composable(Routes.PLAYLISTS) {
                PlaylistsScreen(onBack = back, onOpenPlaylist = { navController.navigate(Routes.playlist(it)) })
            }
            composable(Routes.PLAYLIST, arguments = listOf(navArgument("id") { type = NavType.StringType })) { entry ->
                val id = entry.arguments?.getString("id").orEmpty()
                PlaylistDetailScreen(playlistId = id, onBack = back, onOpenNowPlaying = openNowPlaying)
            }
            composable(Routes.FAVORITES) {
                FavoritesScreen(onBack = back, onOpenNowPlaying = openNowPlaying)
            }
            composable(Routes.HISTORY) {
                HistoryScreen(onBack = back, onOpenNowPlaying = openNowPlaying)
            }
            composable(Routes.RANKINGS) {
                RankingsScreen(onBack = back, onOpenNowPlaying = openNowPlaying)
            }
            composable(Routes.SETTINGS) {
                SettingsScreen(user = user, onBack = back)
            }
        }
        }

        if (nowPlayingOpen) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .zIndex(1f)
            ) {
                NowPlayingScreen(onBack = closeNowPlaying)
            }
        }
    }
}
