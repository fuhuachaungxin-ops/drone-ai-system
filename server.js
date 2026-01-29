const express = require('express');
const app = express();

// 强制 JSON 解析 - 必须在最开头
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 定义三个东莞机场
const airports = {
  airport1: {
    name: '顶好大厦机场',
    lat: 23.018,
    lng: 113.766,
    altitude: 20
  },
  airport2: {
    name: '创投大厦机场',
    lat: 22.950,
    lng: 113.894,
    altitude: 25
  },
  airport3: {
    name: '怡丰昌盛机场',
    lat: 23.010,
    lng: 113.757,
    altitude: 18
  }
};

// 计算距离函数
function calculateDistance(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
    Math.sin(dLng/2) * Math.sin(dLng/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

// 就近调度算法
function findNearestAirport(targetLat, targetLng) {
  let nearestAirport = null;
  let minDistance = Infinity;
  
  console.log(`🔍 为目标点 (${targetLat}, ${targetLng}) 寻找最近机场:`);
  
  Object.keys(airports).forEach(key => {
    const airport = airports[key];
    const distance = calculateDistance(airport.lat, airport.lng, targetLat, targetLng);
    
    console.log(`   📏 ${airport.name}: ${distance.toFixed(2)}km`);
    
    if (distance < minDistance) {
      minDistance = distance;
      nearestAirport = { ...airport, distance: distance };
    }
  });
  
  if (nearestAirport) {
    console.log(`   🎯 选中: ${nearestAirport.name} (${nearestAirport.distance.toFixed(2)}km)`);
  }
  
  return nearestAirport;
}

// 超级兼容的数据提取函数
function extractFlightData(requestBody) {
  console.log('🔍 开始超级兼容解析...');
  console.log('📦 原始数据:', JSON.stringify(requestBody, null, 2));
  
  let flightData = null;
  let source = '';
  
  // 优先级 1: req.body.flight_data
  if (requestBody.flight_data) {
    flightData = requestBody.flight_data;
    source = 'flight_data';
    console.log('✅ 在 flight_data 中找到数据');
  }
  // 优先级 2: req.body.flight_command.flight_data
  else if (requestBody.flight_command && requestBody.flight_command.flight_data) {
    flightData = requestBody.flight_command.flight_data;
    source = 'flight_command.flight_data';
    console.log('✅ 在 flight_command.flight_data 中找到数据');
  }
  // 优先级 3: 检查是否是 Coze 任务格式
  else if (requestBody.target_coordinate || requestBody.mission_id) {
    console.log('✅ 检测到 Coze 任务格式，开始转换...');
    
    // 解析 target_coordinate 字符串
    let lat = 0, lng = 0;
    if (requestBody.target_coordinate) {
      const coords = requestBody.target_coordinate.split(',');
      if (coords.length === 2) {
        lat = parseFloat(coords[0].trim());
        lng = parseFloat(coords[1].trim());
        console.log(`🎯 解析坐标字符串: "${requestBody.target_coordinate}" → lat: ${lat}, lng: ${lng}`);
      }
    }
    
    // 构造标准格式
    flightData = {
      lat: lat,
      lng: lng,
      latitude: lat,
      longitude: lng,
      location: requestBody.task_type || requestBody.mission_id || '任务点',
      altitude: requestBody.flight_params?.altitude || 50,
      mission_id: requestBody.mission_id,
      task_type: requestBody.task_type,
      weather_status: requestBody.weather_status,
      risk_level: requestBody.risk_level
    };
    source = 'coze_mission_format';
    console.log('✅ Coze 格式转换完成');
  }
  // 优先级 4: 直接把 req.body 当作数据源
  else if (requestBody.lat || requestBody.latitude || requestBody.location) {
    flightData = requestBody;
    source = 'root';
    console.log('✅ 直接使用根级别数据');
  }
  // 额外兼容：尝试其他可能的嵌套结构
  else if (requestBody.command && requestBody.command.flight_data) {
    flightData = requestBody.command.flight_data;
    source = 'command.flight_data';
    console.log('✅ 在 command.flight_data 中找到数据');
  }
  else if (requestBody.data) {
    flightData = requestBody.data;
    source = 'data';
    console.log('✅ 在 data 中找到数据');
  }
  else if (requestBody.payload) {
    flightData = requestBody.payload;
    source = 'payload';
    console.log('✅ 在 payload 中找到数据');
  }
  
  if (flightData) {
    console.log(`📄 提取的数据 (来源: ${source}):`, JSON.stringify(flightData, null, 2));
  } else {
    console.log('❌ 未找到有效数据');
  }
  
  return { data: flightData, source: source };
}

// 坐标安全转换函数
function safeParseCoordinate(value, fieldName) {
  if (value === undefined || value === null) {
    console.log(`⚠️ ${fieldName} 为空`);
    return 0;
  }
  
  // 如果是字符串，尝试转换为数字
  if (typeof value === 'string') {
    console.log(`🔄 ${fieldName} 是字符串 "${value}"，转换为数字`);
    const parsed = parseFloat(value);
    if (isNaN(parsed)) {
      console.log(`❌ ${fieldName} 转换失败: "${value}"`);
      return 0;
    }
    return parsed;
  }
  
  // 如果已经是数字，直接返回
  if (typeof value === 'number') {
    console.log(`✅ ${fieldName} 已是数字: ${value}`);
    return value;
  }
  
  console.log(`⚠️ ${fieldName} 类型未知: ${typeof value}, 值: ${value}`);
  return parseFloat(value) || 0;
}

app.post('/drone/command', (req, res) => {
    console.log('\n🚁 ===== 收到 Coze 调度请求 =====');
    console.log('⏰ 时间:', new Date().toLocaleString());
    
    // 检查 Content-Type
    const contentType = req.headers['content-type'];
    console.log('🔍 Content-Type:', contentType);
    
    // 如果没有 Content-Type，尝试强制解析
    if (!contentType) {
        console.log('⚠️ 警告: 缺少 Content-Type，尝试强制解析...');
        
        // 尝试手动解析原始数据
        let rawBody = '';
        req.on('data', chunk => {
            rawBody += chunk.toString();
        });
        
        req.on('end', () => {
            console.log('📦 原始数据:', rawBody);
            try {
                const parsedBody = JSON.parse(rawBody);
                req.body = parsedBody;
                processRequest();
            } catch (error) {
                console.log('❌ JSON 解析失败:', error.message);
                return res.status(400).json({
                    error: '数据格式错误',
                    message: '请设置 Content-Type: application/json',
                    receivedContentType: contentType
                });
            }
        });
        
        return; // 等待数据接收完成
    }
    
    processRequest();
    
    function processRequest() {
        // 检查是否收到空数据
        if (!req.body || Object.keys(req.body).length === 0) {
            console.log('❌ 收到空数据 {}');
            console.log('📋 请求头:', JSON.stringify(req.headers, null, 2));
            
            return res.status(400).json({
                error: '收到空数据',
                contentType: req.headers['content-type'],
                message: '请检查 Content-Type 是否为 application/json',
                solution: '在 Coze HTTP 节点中添加 Header: Content-Type: application/json'
            });
        }
        
        // 超级兼容解析
        const { data: flightData, source } = extractFlightData(req.body);
        
        if (!flightData) {
            console.log('❌ 所有解析方式都失败了');
            return res.status(400).json({
                error: '数据解析失败',
                receivedData: req.body,
                supportedFormats: [
                    'flight_data',
                    'flight_command.flight_data',
                    'root level (直接包含 lat, lng)',
                    'command.flight_data',
                    'data',
                    'payload'
                ]
            });
        }
        
        // 坐标安全转换
        console.log('🔄 开始坐标安全转换...');
        const lat = safeParseCoordinate(flightData.lat || flightData.latitude, 'latitude');
        const lng = safeParseCoordinate(flightData.lng || flightData.longitude || flightData.lon, 'longitude');
        const location = flightData.location || flightData.name || flightData.destination || '未知位置';
        const altitude = safeParseCoordinate(flightData.altitude || flightData.height, 'altitude') || 50;
        
        console.log('🎯 最终解析结果:');
        console.log(`   位置: ${location}`);
        console.log(`   纬度: ${lat} (类型: ${typeof lat})`);
        console.log(`   经度: ${lng} (类型: ${typeof lng})`);
        console.log(`   高度: ${altitude}m (类型: ${typeof altitude})`);
        console.log(`   数据来源: ${source}`);
        
        // 验证坐标有效性
        if (lat === 0 && lng === 0) {
            console.log('❌ 坐标无效 (0, 0)');
            return res.status(400).json({
                error: '坐标无效',
                extractedData: { lat, lng, location, altitude, source },
                originalData: flightData
            });
        }
        
        if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
            console.log('❌ 坐标超出有效范围');
            return res.status(400).json({
                error: '坐标超出范围',
                coordinates: { lat, lng },
                validRange: 'lat: [-90, 90], lng: [-180, 180]'
            });
        }
        
        // 执行就近调度算法
        const nearestAirport = findNearestAirport(lat, lng);
        
        if (!nearestAirport) {
            console.log('❌ 没有可用机场');
            return res.status(500).json({ error: '没有可用机场' });
        }
        
        // 打印调度结果
        console.log(`🚁 正在调度距离任务点最近的 ${nearestAirport.name} 无人机`);
        console.log(`📍 任务目标: ${location}`);
        console.log(`📏 飞行距离: ${nearestAirport.distance.toFixed(2)}km`);
        console.log(`⏱️ 预计时间: ${Math.ceil(nearestAirport.distance * 1.5)}分钟`);
        console.log('✅ 调度完成\n');
        
        // 返回成功结果
        res.json({
            success: true,
            message: '调度成功',
            selectedAirport: nearestAirport.name,
            distance: `${nearestAirport.distance.toFixed(2)}km`,
            estimatedTime: `${Math.ceil(nearestAirport.distance * 1.5)}分钟`,
            target: location,
            coordinates: {
                lat: lat,
                lng: lng,
                latitude: lat,  // 添加兼容字段
                longitude: lng, // 添加兼容字段
                altitude: altitude
            },
            flight_data: {  // 添加标准格式
                location: location,
                lat: lat,
                lng: lng,
                latitude: lat,
                longitude: lng,
                altitude: altitude
            },
            debug: {
                dataSource: source,
                originalData: req.body,
                extractedData: flightData
            }
        });
    }
});

// 获取机场信息
app.get('/airports', (req, res) => {
    res.json({
        success: true,
        airports: airports
    });
});

// 静态文件服务
app.use(express.static('public'));

// 启动服务器
// --- 完美合并版本：云端适配 + 详细日志 ---

// 1. 核心变化：优先读取云平台分配的端口 (process.env.PORT)
const PORT = process.env.PORT || 3000; 

// 2. 核心变化：监听 '0.0.0.0'，这相当于打开云服务器的大门
app.listen(PORT, '0.0.0.0', () => {
    console.log('\n🚀 ===== 无人机调度系统（云端增强版）已启动 =====');
    console.log(`🌍 云端访问地址: 你的域名:${PORT}`); // 云端通常不使用 localhost
    console.log(`🔗 API 指令接收路径: /drone/command`);
    
    console.log('\n🏢 当前东莞机场分布:');
    Object.values(airports).forEach(airport => {
        console.log(`   ✈️ ${airport.name}: ${airport.lat}, ${airport.lng} (${airport.altitude}m)`);
    });

    console.log('\n💡 自动适配的数据格式:');
    console.log('   1. flight_data (系统默认)');
    console.log('   2. flight_command.flight_data');
    console.log('   3. Root level coordinates (lat, lng)');
    console.log('   4. 其他兼容格式 (data, payload, command)');

    console.log('\n🔧 云端运行特性:');
    console.log('   ✅ 自动监听云端分配端口');
    console.log('   ✅ 全球 IP 访问允许 (0.0.0.0)');
    console.log('   ✅ 坐标类型强校验与转换');
    console.log('   ✅ 24小时持续挂载就近调度算法');

    console.log('\n🎯 [状态] 正在监听全球 Coze 指令中...\n');
});