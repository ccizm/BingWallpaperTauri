import './style.css';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';

// 支持的分辨率列表
const resolutions = ['1920x1080', '1280x768', '1366x768', '1024x768', '800x600', '800x480', '720x1280', '640x480', '480x800', '400x240', '320x240', '240x320'];

// 当前显示的天数索引（0为今天，1为昨天，-1为明天）
let currentIndex = 0;
// 壁纸数据缓存
let wallpapersCache = [];
// 是否正在加载壁纸
let isLoading = false;
// 设置状态
let settings = {
  autostart: false,
  autoSetDailyWallpaper: false
};

// 初始化页面
document.querySelector('#app').innerHTML = `
  <div class="bing-wallpaper-app">
    <div class="wallpaper-container">
      <img id="wallpaper-image" class="wallpaper" alt="Bing Wallpaper" />
      <!-- 加载动画元素 -->
      <div id="loading-spinner" class="loading-spinner"></div>
    </div>
    <div class="wallpaper-info">
      <p id="wallpaper-copyright" class="copyright"></p>
    </div>
    <div class="controls">
      <button id="prev-btn" class="btn">前一天</button>
      <button id="today-btn" class="btn">今天</button>
      <button id="next-btn" class="btn">后一天</button>
      <button id="settings-btn" class="btn settings-btn">设置</button>
    </div>
  </div>
  
  <!-- 消息提示模态框 -->
  <div id="message-modal" class="modal message-modal">
    <div class="message-modal-content">
      <p id="message-text" class="message-text"></p>
      <button id="message-ok-btn" class="btn message-ok-btn">确定</button>
    </div>
  </div>
  
  <!-- 设置模态框 -->
      <div id="settings-modal" class="modal">
        <div class="modal-content">
        <!-- Tab栏 -->
      <div class="tab-container">
        <button class="tab-btn active" data-tab="settings">设置</button>
        <button class="tab-btn" data-tab="about">关于</button>
      </div>
      <!-- 设置Tab内容 -->
      <div class="tab-content active" id="settings-tab">
        <div class="setting-item">
          <input type="checkbox" id="autostart-checkbox">
          <label for="autostart-checkbox">开机自启动</label>
        </div>
        <div class="setting-item">
          <input type="checkbox" id="auto-set-daily-checkbox">
          <label for="auto-set-daily-checkbox">每日自动设置当日壁纸</label>
        </div>
      </div>
      <!-- 关于Tab内容 -->
      <div class="tab-content" id="about-tab">
        <div class="about-content">
          <h3>必应壁纸</h3>
          <p>版本: 0.1.0</p>
          <p>这个应用可以设置必应壁纸作为桌面背景。</p>
          <ul>
            <li>作者：Siem Yan（ccizm）</li>
            <li>网址：<a href="https://github.com/ccizm/BingWallpaperTauri" target="_blank">https://github.com/ccizm/BingWallpaperTauri</a></li>
          </ul>
        </div>
      </div>
      <div class="modal-footer">
        <button id="save-settings-btn" class="btn settings-btn">保存设置</button>
      </div>
    </div>
  </div>
`;

// 加载壁纸函数
async function loadWallpaper(idx) {
  try {
    // 显示加载动画
    showLoadingState();
    
    // 检查缓存
    if (wallpapersCache[idx] && wallpapersCache[idx].loaded) {
      displayWallpaper(wallpapersCache[idx]);
      return;
    }

    // 设置加载状态为true，并更新按钮状态
    isLoading = true;
    updateButtonStates();
    
    // 使用Tauri invoke调用Rust后端函数
    console.log('调用Tauri命令获取壁纸数据，索引:', Math.max(0, idx));
    const data = await invoke('get_bing_wallpaper', { idx: Math.max(0, idx) });
    console.log('获取到壁纸数据:', data);

    if (data.images && data.images.length > 0) {
      const imageData = data.images[0];
      
      // 保存到缓存
      wallpapersCache[idx] = {
        url: imageData.url,  // Rust后端已返回完整URL
        copyright: imageData.copyright,
        loaded: true
      };
      
      displayWallpaper(wallpapersCache[idx]);
    } else {
      // 如果没有获取到壁纸数据，标记该索引没有壁纸
      wallpapersCache[idx] = { loaded: false };
      hideLoadingState();
      document.querySelector('#wallpaper-copyright').textContent = '没有找到壁纸';
    }
  } catch (error) {
    console.error('加载壁纸失败:', error);
    hideLoadingState();
    document.querySelector('#wallpaper-copyright').textContent = '加载壁纸失败，请重试';
    // 出错时也标记该索引没有壁纸
    wallpapersCache[idx] = { loaded: false };
  } finally {
    // 无论成功失败，设置加载状态为false
    isLoading = false;
    updateButtonStates();
  }
}

// 显示壁纸函数
function displayWallpaper(wallpaperData) {
  const imgElement = document.querySelector('#wallpaper-image');
  const copyrightElement = document.querySelector('#wallpaper-copyright');
  
  // 移除之前的loaded类，重置透明度
  imgElement.classList.remove('loaded');
  
  // 设置新图片源
  imgElement.onload = function() {
    // 图片加载完成后显示并触发淡入效果
    setTimeout(() => {
      imgElement.classList.add('loaded');
      hideLoadingState();
    }, 100);
  };
  
  imgElement.src = wallpaperData.url;
  copyrightElement.textContent = wallpaperData.copyright;
  copyrightElement.title = wallpaperData.copyright;
  
  // 更新按钮状态
  updateButtonStates();
}

// 显示加载状态
function showLoadingState() {
  document.querySelector('#loading-spinner').style.display = 'block';
}

// 隐藏加载状态
function hideLoadingState() {
  document.querySelector('#loading-spinner').style.display = 'none';
}

// 设置壁纸函数
async function setWallpaper(showNotification = true) {
  if (!wallpapersCache[currentIndex] || !wallpapersCache[currentIndex].loaded) {
    if (showNotification) {
      await showMessage('壁纸未加载，请稍后再试');
    }
    return;
  }
  
  try {
    const imageUrl = wallpapersCache[currentIndex].url;
    console.log('调用set_wallpaper命令设置壁纸:', imageUrl);
    
    // 设置加载状态
    isLoading = true;
    updateButtonStates();
    
    // 调用Rust后端命令
    await invoke('set_wallpaper', { imageUrl });
    
    // 如果是手动设置壁纸（showNotification为true），并且开启了每日自动设置壁纸，关闭它并提示用户
    if (showNotification && settings.autoSetDailyWallpaper) {
      settings.autoSetDailyWallpaper = false;
      const autoSetCheckbox = document.querySelector('#auto-set-daily-checkbox');
      if (autoSetCheckbox) {
        autoSetCheckbox.checked = false;
      }
      // 保存设置
      await saveSettings();
      await showMessage('壁纸设置成功！已自动关闭每日自动设置壁纸选项，因为您手动设置了壁纸。');
    } else if (showNotification) {
      // 显示成功提示
      await showMessage('壁纸设置成功！');
    } else {
      console.log('壁纸自动更新设置成功');
    }
  } catch (error) {
    console.error('设置壁纸失败:', error);
    if (showNotification) {
      await showMessage('设置壁纸失败，请重试');
    }
  } finally {
    // 恢复状态
    isLoading = false;
    updateButtonStates();
  }
}

// 每30分钟自动更新壁纸数据
function setupAutoUpdateWallpaper() {
  // 30分钟 = 30 * 60 * 1000 毫秒
  const updateInterval = 30 * 60 * 1000;
  
  console.log('设置壁纸自动更新，间隔为30分钟');
  
  // 设置定时器
  setInterval(async () => {
    console.log('执行定时壁纸更新...');
    
    // 保存当前索引
    const wasTodayWallpaper = currentIndex === 0;
    
    // 清除壁纸缓存，强制重新加载数据
    wallpapersCache = {};
    
    // 如果之前是查看今天的壁纸，则重新加载今天的壁纸
    if (wasTodayWallpaper) {
      currentIndex = 0;
      await loadWallpaper(currentIndex);
      
      // 等待壁纸加载完成后，检查是否需要自动设置壁纸
      setTimeout(async () => {
        if (settings.autoSetDailyWallpaper && wallpapersCache[currentIndex] && wallpapersCache[currentIndex].loaded) {
          console.log('自动更新后，检测到启用了每日自动设置壁纸，准备设置壁纸...');
          // 自动设置壁纸，不显示通知
          await setWallpaper(false);
        }
      }, 1000);
    }
    
  }, updateInterval);
}

// 显示设置模态框
function showSettingsModal() {
  const modal = document.querySelector('#settings-modal');
  modal.style.display = 'flex';
  
  // 加载当前设置状态
  document.querySelector('#autostart-checkbox').checked = settings.autostart;
  document.querySelector('#auto-set-daily-checkbox').checked = settings.autoSetDailyWallpaper;
  
  // 显示设置Tab并隐藏保存按钮
  updateTabVisibility();
}

// 初始化Tab切换功能
function initTabNavigation() {
  const tabBtns = document.querySelectorAll('.tab-btn');
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      // 移除所有tab按钮的active类
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      // 添加当前tab按钮的active类
      btn.classList.add('active');
      
      // 更新Tab显示
      updateTabVisibility();
    });
  });
}

// 更新Tab显示和保存按钮可见性
function updateTabVisibility() {
  const activeTab = document.querySelector('.tab-btn.active').dataset.tab;
  const tabContents = document.querySelectorAll('.tab-content');
  const saveBtn = document.querySelector('#save-settings-btn');
  
  // 显示对应的tab内容
  tabContents.forEach(content => {
    content.classList.remove('active');
    if (content.id === `${activeTab}-tab`) {
      content.classList.add('active');
    }
  });
}

// 隐藏设置模态框
function hideSettingsModal() {
  const modal = document.querySelector('#settings-modal');
  modal.style.display = 'none';
}

// 保存设置
async function saveSettings() {
  try {
    // 获取表单值
    const autostart = document.querySelector('#autostart-checkbox').checked;
    const autoSetDaily = document.querySelector('#auto-set-daily-checkbox').checked;
    
    // 更新设置对象
    settings.autostart = autostart;
    settings.autoSetDailyWallpaper = autoSetDaily;
    
    // 应用开机自启动设置
    await invoke('set_autostart', { enable: autostart });
    
    // 保存到本地存储
    localStorage.setItem('bingWallpaperSettings', JSON.stringify(settings));
    
    console.log('设置已保存:', settings);
    
  } catch (error) {
    console.error('保存设置失败:', error);
    await showMessage('保存设置失败，请重试');
  }
}

// 加载设置
async function loadSettings() {
  try {
    // 从本地存储加载设置
    const savedSettings = localStorage.getItem('bingWallpaperSettings');
    if (savedSettings) {
      settings = JSON.parse(savedSettings);
    }
    
    // 检查实际的开机自启动状态
    try {
      const autostartEnabled = await invoke('check_autostart');
      settings.autostart = autostartEnabled;
    } catch (error) {
      console.error('检查开机自启动状态失败:', error);
    }
    
    console.log('设置已加载:', settings);
  } catch (error) {
    console.error('加载设置失败:', error);
  }
}

// 更新按钮状态
function updateButtonStates() {
  const prevBtn = document.querySelector('#prev-btn');
  const nextBtn = document.querySelector('#next-btn');
  const todayBtn = document.querySelector('#today-btn');
  
  // 如果正在加载，禁用所有按钮
  if (isLoading) {
    prevBtn.disabled = true;
    nextBtn.disabled = true;
    todayBtn.disabled = true;
    return;
  }
  
  // 前一天按钮：如果当前索引大于等于7或者下一个索引已经确认没有壁纸，则禁用
  const nextIndex = currentIndex + 1;
  prevBtn.disabled = currentIndex >= 7 || (wallpapersCache[nextIndex] && !wallpapersCache[nextIndex].loaded);
  
  // 后一天按钮：不能查看未来的壁纸，且当天壁纸没有后一天
  nextBtn.disabled = currentIndex < 0 || currentIndex === 0;
  
  // 今天按钮：如果当前已经是今天的壁纸，则禁用
  todayBtn.disabled = currentIndex === 0;
}

// 添加按钮事件监听
async function setupEventListeners() {
  // 初始化Tab导航
  initTabNavigation();
  
  // 移除之前可能添加的事件监听器（如果存在）
  const prevBtn = document.querySelector('#prev-btn');
  const todayBtn = document.querySelector('#today-btn');
  const nextBtn = document.querySelector('#next-btn');
  
  // 为按钮添加唯一的事件处理函数，避免重复添加
  const handlePrevClick = () => {
    // 检查按钮是否被禁用
    if (!isLoading) {
      currentIndex++;
      loadWallpaper(currentIndex);
    }
  };
  
  const handleTodayClick = () => {
    // 检查按钮是否被禁用
    if (!isLoading) {
      currentIndex = 0;
      loadWallpaper(currentIndex);
    }
  };
  
  const handleNextClick = () => {
    // 检查按钮是否被禁用
    if (!isLoading) {
      currentIndex--;
      loadWallpaper(currentIndex);
    }
  };
  
  // 添加按钮事件监听器
  prevBtn.addEventListener('click', handlePrevClick);
  todayBtn.addEventListener('click', handleTodayClick);
  nextBtn.addEventListener('click', handleNextClick);
  
  // 设置按钮点击事件
  document.querySelector('#settings-btn').addEventListener('click', showSettingsModal);
  
  // 保存设置按钮
  document.querySelector('#save-settings-btn').addEventListener('click', async () => {
    await saveSettings();
    hideSettingsModal();
  });
  
  // 点击模态框外部关闭模态框
  window.addEventListener('click', (event) => {
    const modal = document.querySelector('#settings-modal');
    if (event.target === modal) {
      hideSettingsModal();
    }
  });
  
  // 按ESC键关闭模态框
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      hideSettingsModal();
      hideMessageModal();
    }
  });
  
  // 获取图片元素并添加点击事件，用于设置壁纸
  const imgElement = document.querySelector('#wallpaper-image');
  imgElement.addEventListener('click', setWallpaper);
  imgElement.title = '点击设置为桌面壁纸';
  
  // 监听窗口焦点事件，当窗口获得焦点时更新按钮状态
  const currentWindow = getCurrentWindow();
  await currentWindow.listen('tauri://focus', () => {
    console.log('Window focused, updating button states');
    updateButtonStates();
  });
  
  // 监听自定义的窗口显示事件
  await listen('window-shown', () => {
    console.log('Window shown, updating button states');
    updateButtonStates();
  });
}

// 初始化应用程序
async function initApp() {
  try {
    console.log('Initializing app...');
    
    // 加载设置
    await loadSettings();
    
    // 添加按钮事件监听
    await setupEventListeners();
    
    // 加载今日壁纸
    await loadWallpaper(0);
    
    // 如果启用了每日自动设置壁纸，并且当前是今天的壁纸，则自动设置壁纸
    if (settings.autoSetDailyWallpaper && currentIndex === 0) {
      // 等待壁纸加载完成
      setTimeout(async () => {
        try {
          // 检查壁纸是否已加载
          if (wallpapersCache[currentIndex] && wallpapersCache[currentIndex].loaded) {
            console.log('应用启动时自动设置壁纸...');
            // 调用设置壁纸函数，但不显示消息提示，避免打扰用户
            await setWallpaper(false);
          }
        } catch (error) {
          console.error('自动设置壁纸失败:', error);
        }
      }, 1000); // 等待1秒确保壁纸完全加载
    }
    
    // 设置每30分钟自动更新壁纸数据
    setupAutoUpdateWallpaper();
    
    // 禁用右键菜单
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    
    // 禁用文本选择
    document.addEventListener('selectstart', (e) => e.preventDefault());
    
    // 禁用拖动
    document.addEventListener('dragstart', (e) => e.preventDefault());
    
    console.log('App initialized successfully');
  } catch (error) {
    console.error('Failed to initialize app:', error);
    showMessageModal('错误', '初始化失败: ' + error.message);
  }
}

// 自定义消息模态框函数
function showMessage(text) {
  const messageModal = document.querySelector('#message-modal');
  const messageText = document.querySelector('#message-text');
  
  // 设置消息文本
  messageText.textContent = text;
  
  // 显示模态框
  messageModal.style.display = 'flex';
  
  // 返回一个Promise，当用户点击确定按钮时解析
  return new Promise((resolve) => {
    // 移除之前的事件监听器（如果存在）
    const okBtn = document.querySelector('#message-ok-btn');
    const newOkBtn = okBtn.cloneNode(true);
    okBtn.parentNode.replaceChild(newOkBtn, okBtn);
    
    // 添加新的事件监听器
    newOkBtn.addEventListener('click', () => {
      hideMessageModal();
      resolve();
    });
    
    // 点击模态框背景也可以关闭
    messageModal.addEventListener('click', (event) => {
      if (event.target === messageModal) {
        hideMessageModal();
        resolve();
      }
    });
  });
}

// 隐藏消息模态框
function hideMessageModal() {
  const messageModal = document.querySelector('#message-modal');
  messageModal.style.display = 'none';
}

// 启动应用
initApp().catch(error => {
  console.error('初始化应用失败:', error);
  showMessage('初始化应用失败: ' + error.message);
});