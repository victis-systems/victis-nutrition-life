# Builds libvictisspeech.so (voice entry, Whisper on the phone; the same build as Victis Sleep's): whisper.cpp (from the pinned git submodule android-app/whisper.cpp) plus a small
# JNI bridge. Everything is compiled from source here; no prebuilt binaries.
cmake_minimum_required(VERSION 3.22)
project(victisspeech C CXX)

set(WHISPER_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../../../../whisper.cpp)
if(NOT EXISTS ${WHISPER_DIR}/CMakeLists.txt)
  message(FATAL_ERROR "whisper.cpp is missing. Run: git submodule update --init")
endif()

set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(WHISPER_CURL OFF CACHE BOOL "" FORCE)
set(WHISPER_SDL2 OFF CACHE BOOL "" FORCE)
set(WHISPER_ALL_WARNINGS OFF CACHE BOOL "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
# ggml's own thread pool; no OpenMP runtime to ship.
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)

if(ANDROID_ABI STREQUAL "arm64-v8a")
  # ARMv8.2 with half-precision maths: every phone core since about 2018 (Cortex-A55/A75 and later).
  set(GGML_CPU_ARM_ARCH "armv8.2-a+fp16" CACHE STRING "" FORCE)
elseif(ANDROID_ABI STREQUAL "x86_64")
  # The x86_64 build is for the emulator on a PC, which passes the PC's AVX2 through.
  set(GGML_AVX ON CACHE BOOL "" FORCE)
  set(GGML_AVX2 ON CACHE BOOL "" FORCE)
  set(GGML_FMA ON CACHE BOOL "" FORCE)
  set(GGML_F16C ON CACHE BOOL "" FORCE)
endif()

add_subdirectory(${WHISPER_DIR} whisper EXCLUDE_FROM_ALL)

add_library(victisspeech SHARED victisspeech.c)
target_link_libraries(victisspeech PRIVATE whisper log android)
if(NOT CMAKE_BUILD_TYPE STREQUAL "Debug")
  target_compile_options(victisspeech PRIVATE -O3)
endif()
# 16 KB page alignment, required for apps targeting Android 15 and later.
target_link_options(victisspeech PRIVATE "-Wl,-z,max-page-size=16384")
