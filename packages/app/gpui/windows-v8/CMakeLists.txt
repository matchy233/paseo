cmake_minimum_required(VERSION 3.21)
find_package(Git REQUIRED)
set(engine "${CMAKE_CURRENT_LIST_DIR}/../node_modules/@react-native-gpui/v8/desktop")
file(TO_CMAKE_PATH "$ENV{RN_GPUI_V8_ROOT}" sdk)

# The pinned engine CMakeLists is the source of truth for the V8 host files.
file(READ "${engine}/CMakeLists.txt" engine_cmake)
if(NOT engine_cmake MATCHES "PROPERTY RN_GPUI_JS_ENGINE_SOURCES[ \t\r\n]+((\"[^\"]+\"[ \t\r\n]*)+)\\)")
  message(FATAL_ERROR "Pinned V8 engine CMakeLists.txt has no RN_GPUI_JS_ENGINE_SOURCES list")
endif()
string(REGEX MATCHALL "[A-Za-z0-9_]+\\.cpp" engine_sources "${CMAKE_MATCH_1}")
if(NOT engine_sources)
  message(FATAL_ERROR "Pinned V8 engine source list is empty")
endif()

# Keep the cache format and scheduling in the pinned engine. Only the build copy uses Windows file APIs.
file(STRINGS "${CMAKE_CURRENT_LIST_DIR}/code-cache.patch" patch_headers REGEX "^--- a/")
set(patched_sources)
foreach(header IN LISTS patch_headers)
  string(REGEX REPLACE "^--- a/" "" patched "${header}")
  list(APPEND patched_sources "${patched}")
  configure_file("${engine}/${patched}" "${patched}" @ONLY NEWLINE_STYLE UNIX)
endforeach()
configure_file(code-cache.patch code-cache.patch @ONLY NEWLINE_STYLE UNIX)
execute_process(
  COMMAND "${GIT_EXECUTABLE}" apply --no-index code-cache.patch
  WORKING_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}"
  COMMAND_ERROR_IS_FATAL ANY)

# V8Runtime.cpp and V8CodeCache.cpp both define a file-local steadyNowMs.
set_source_files_properties("${CMAKE_CURRENT_BINARY_DIR}/V8CodeCache.cpp"
  DIRECTORY "${CMAKE_SOURCE_DIR}" PROPERTIES SKIP_UNITY_BUILD_INCLUSION ON)

add_library(paseo_windows_v8 SHARED IMPORTED GLOBAL)
set_target_properties(paseo_windows_v8 PROPERTIES
  IMPORTED_IMPLIB "${sdk}/v8.lib"
  IMPORTED_LOCATION "${sdk}/v8.dll"
  INTERFACE_INCLUDE_DIRECTORIES "${sdk}/include")

set(windows_v8_sources)
foreach(source IN LISTS engine_sources)
  if(NOT EXISTS "${engine}/${source}")
    message(FATAL_ERROR "Pinned V8 engine is missing ${source}")
  endif()
  if(source IN_LIST patched_sources)
    list(APPEND windows_v8_sources "${CMAKE_CURRENT_BINARY_DIR}/${source}")
  else()
    list(APPEND windows_v8_sources "${engine}/${source}")
  endif()
endforeach()
set_property(GLOBAL APPEND PROPERTY RN_GPUI_JS_ENGINE_SOURCES ${windows_v8_sources})
set_property(GLOBAL APPEND PROPERTY RN_GPUI_JS_ENGINE_INCLUDE_DIRS "${sdk}/include" "${engine}")
set_property(GLOBAL APPEND PROPERTY RN_GPUI_JS_ENGINE_DEFINITIONS
  V8_COMPRESS_POINTERS V8_COMPRESS_POINTERS_IN_MULTIPLE_CAGES
  V8_31BIT_SMIS_ON_64BIT_ARCH V8_EXTERNAL_CODE_SPACE V8_TLS_USED_IN_LIBRARY
  USING_V8_SHARED USING_V8_PLATFORM_SHARED)
set_property(GLOBAL APPEND PROPERTY RN_GPUI_JS_ENGINE_DEPS paseo_windows_v8)
